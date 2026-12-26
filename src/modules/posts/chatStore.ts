import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { streamAi } from "@/lib/ai";
import type { AssistantAi } from "@/lib/assistantSettings";
import { readStored, writeStored } from "@/modules/jobs/stored";
import type { AskTurn } from "@/modules/observatory/aiAsk";
import { chatTitle, newChat, saveChat, SIGNAL_CHATS, type AskChat } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { splitQuote, withQuote } from "@/modules/observatory/quote";
import { applyActions, chatInput, parseActions, readStudio, splitReply, type Applied } from "./chatAi";
import type { Platform } from "./model";

const DRAFT_KEY = "luma-posts-chat-draft";
const QUOTE_KEY = "luma-posts-chat-quote";
const LAST_KEY = "luma-posts-chat-last";
const PAINT_MS = 60;

export interface LiveReply {
  chat: string;
  text: string;
  thinking: string;
  saving: boolean;
}

interface ChatState {
  chat: AskChat;
  live: LiveReply | null;
  draft: string;
  quote: string;
  focus: number;
}

export interface ChatJob {
  ai: AssistantAi;
  folder: string;
  guides: string[];
  platform: Platform;
  onSaved: () => void;
  onApplied: (done: Applied) => Promise<void>;
}

const fresh = () => newChat(SIGNAL_CHATS);

let state: ChatState = { chat: fresh(), live: null, draft: readStored(DRAFT_KEY, ""), quote: readStored(QUOTE_KEY, ""), focus: 0 };
let stop: AbortController | null = null;
const listeners = new Set<() => void>();
const open = new Map<string, AskChat>();

const set = (patch: Partial<ChatState>) => {
  state = { ...state, ...patch };
  if (patch.draft !== undefined) writeStored(DRAFT_KEY, patch.draft || null);
  if (patch.quote !== undefined) writeStored(QUOTE_KEY, patch.quote || null);
  listeners.forEach((l) => l());
};

const keep = (chat: AskChat) => {
  open.set(chat.id, chat);
  if (state.chat.id === chat.id) set({ chat });
};

const save = (folder: string, chat: AskChat, onSaved: () => void) =>
  saveChat(folder, chat).then(onSaved, (err: unknown) => void toast.error("Could not save the chat", { description: errorText(err) }));

async function send(job: ChatJob) {
  const ask = state.draft.trim();
  if (!ask || state.live) return;
  const { quote } = state;
  const before = state.chat;
  const asked: AskTurn[] = [...before.turns, { role: "user", text: withQuote(quote, ask) }];
  const chat: AskChat = { ...before, turns: asked, title: before.title || chatTitle(asked), used: Date.now() };
  const ctl = new AbortController();
  let [text, thinking, truncated, timer] = ["", "", false, 0];
  const live = (saving = false) => set({ live: { chat: chat.id, text: splitReply(text).shown, thinking, saving: saving || splitReply(text).block !== null } });
  const finish = (turn: AskTurn) => {
    const now = open.get(chat.id) ?? chat;
    const next = { ...now, turns: [...asked, turn], used: Date.now() };
    keep(next);
    void save(job.folder, next, job.onSaved);
  };
  stop = ctl;
  keep(chat);
  writeStored(LAST_KEY, chat.id);
  set({ draft: "", quote: "" });
  live();
  void save(job.folder, chat, job.onSaved);
  try {
    const studio = await readStudio(job.folder, job.guides);
    if (ctl.signal.aborted) throw new DOMException("Stopped", "AbortError");
    await streamAi(
      chatInput(job.ai, studio, asked, job.platform, new Date()),
      (e) => {
        if (e.type === "text") text += e.text;
        else if (e.type === "thinking") thinking += e.text;
        else if (e.type === "done") truncated = e.truncated;
        timer ||= window.setTimeout(() => {
          timer = 0;
          live();
        }, PAINT_MS);
      },
      ctl.signal,
    );
    window.clearTimeout(timer);
    const { shown, block } = splitReply(text);
    if (!shown.trim() && block === null) throw new Error("The AI reply was empty");
    let done: Applied = { changes: [], refs: [], problems: [] };
    if (block !== null) {
      live(true);
      const said = asked.filter((t) => t.role === "user").map((t) => t.text).join("\n");
      try {
        const actions = parseActions(block, job.platform);
        done = await applyActions(actions, studio, said, new Date());
        if (!actions.length) done.problems.push("Nothing in the reply could be saved. Ask again.");
      } catch {
        done.problems.push(truncated ? "The reply was cut off, so nothing was saved. Ask for fewer at once." : "What it wrote could not be read, so nothing was saved. Ask again.");
      }
    }
    finish({ role: "assistant", text: shown.trim() || (done.refs.length ? "Done." : "Nothing was saved."), ...(thinking && { thinking }), ...(truncated && { truncated }), ...(done.refs.length && { sources: done.refs }) });
    if (done.problems.length) toast.error("Not everything was saved", { description: [...new Set(done.problems)].join(" ") });
    if (done.changes.length) await job.onApplied(done);
  } catch (err) {
    const partial = splitReply(text).shown.trim();
    if (ctl.signal.aborted && partial) finish({ role: "assistant", text: partial, ...(thinking && { thinking }), truncated: true });
    else {
      keep({ ...(open.get(chat.id) ?? chat), turns: before.turns });
      if (before.turns.length) void save(job.folder, { ...chat, turns: before.turns }, job.onSaved);
      if (!state.draft && state.chat.id === chat.id) set({ draft: ask, quote });
      if (!ctl.signal.aborted) toast.error("Could not ask the AI", { description: errorText(err) });
    }
  } finally {
    window.clearTimeout(timer);
    stop = null;
    set({ live: null });
  }
}

export const signalChat = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => state,
  send,
  stop: () => stop?.abort(),
  setDraft: (draft: string) => set({ draft }),
  attach: (quote: string) => set({ quote, focus: state.focus + 1 }),
  detach: () => set({ quote: "" }),
  lastId: () => readStored<string | null>(LAST_KEY, null),
  cached: (id: string) => open.get(id),
  start: () => {
    writeStored(LAST_KEY, null);
    set({ chat: fresh() });
  },
  /** Shows a saved chat. A question that never got its answer goes back into the box. */
  show: (saved: AskChat) => {
    const chat = open.get(saved.id) ?? saved;
    const last = chat.turns[chat.turns.length - 1];
    writeStored(LAST_KEY, chat.id);
    if (last?.role !== "user" || state.live?.chat === chat.id) return keepShown(chat);
    const { quote, text } = splitQuote(last.text);
    keepShown({ ...chat, turns: chat.turns.slice(0, -1) });
    if (!state.draft) set({ draft: text, quote });
  },
  patch: (folder: string, chat: AskChat, fields: Partial<AskChat>, onSaved: () => void) => {
    const next = { ...(open.get(chat.id) ?? chat), ...fields };
    keep(next);
    return save(folder, next, onSaved);
  },
  forget: (id: string) => {
    open.delete(id);
    if (state.live?.chat === id) stop?.abort();
    if (state.chat.id === id) signalChat.start();
  },
};

function keepShown(chat: AskChat) {
  open.set(chat.id, chat);
  set({ chat });
}

export const useSignalChat = () => useSyncExternalStore(signalChat.subscribe, signalChat.get);
