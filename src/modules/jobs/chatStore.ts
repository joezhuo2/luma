import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cleanImages, ONLY_IMAGES } from "@/lib/chatImages";
import { isDesktop } from "@/lib/platform";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { chatTitle, newChat, saveChat, VOYAGE_CHATS, type AskChat } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { withQuote } from "@/modules/observatory/quote";
import { openChrome, vaultFolder } from "@/modules/posts/routine";
import { readSkill, skillChoice, streamSkill } from "./skill";
import { readStored, writeStored } from "./stored";
import { cardKey, cardName, changedCards } from "./tracker";

const DRAFT_KEY = "luna-jobs-chat-draft";
const QUOTE_KEY = "luna-jobs-chat-quote";
const LAST_KEY = "luna-jobs-chat-last";
const IMAGES_KEY = "luna-jobs-chat-images";
const PAINT_MS = 60;
const MAX_LINKS = 30;
const STOPPED = "This stopped before it was done. Ask it to go on, or start again.";
const NO_CHROME = /^\/(clear-cache|batch-size|score-cutoff|scoring|linkedin-search|cover-letter|outcome)\b/;
const USES_CHROME = /^\/|https?:\/\/|\b(search|find|look for|apply|applying|application|score|tailor|sync|submit|fill|linkedin|chrome)\b/i;

export interface LiveReply {
  chat: string;
  text: string;
  step: string;
}

interface ChatState {
  chat: AskChat;
  live: LiveReply | null;
  draft: string;
  quote: string;
  images: string[];
  focus: number;
}

export interface ChatJob {
  folder: string;
  onSaved: () => void;
  onRan: () => Promise<unknown>;
}

const fresh = (): AskChat => ({ ...newChat(VOYAGE_CHATS), session: crypto.randomUUID() });

let state: ChatState = { chat: fresh(), live: null, draft: readStored(DRAFT_KEY, ""), quote: readStored(QUOTE_KEY, ""), images: cleanImages(readStored<unknown>(IMAGES_KEY, [])), focus: 0 };
let stop: AbortController | null = null;
const listeners = new Set<() => void>();
const open = new Map<string, AskChat>();
const inChrome = new Set<string>();

const set = (patch: Partial<ChatState>) => {
  state = { ...state, ...patch };
  if (patch.draft !== undefined) writeStored(DRAFT_KEY, patch.draft || null);
  if (patch.quote !== undefined) writeStored(QUOTE_KEY, patch.quote || null);
  if (patch.images) writeStored(IMAGES_KEY, patch.images.length ? patch.images : null);
  listeners.forEach((l) => l());
};

const keep = (chat: AskChat) => {
  open.set(chat.id, chat);
  if (state.chat.id === chat.id) set({ chat });
};

const save = (folder: string, chat: AskChat, onSaved: () => void) =>
  saveChat(folder, chat).then(onSaved, (err: unknown) => void toast.error("Could not save the chat", { description: errorText(err) }));

export const wantsChrome = (said: string, already: boolean) => !NO_CHROME.test(said) && (already || USES_CHROME.test(said));

/** A command has to come first for Claude Code to run it, so the posting asked about goes behind it. */
export const promptOf = (said: string, quote: string) => (said.startsWith("/") && quote ? `${said}\n\nThe posting:\n${quote}` : withQuote(quote, said));

export function linksTo(before: string, after: string): AskSource[] {
  const changed = changedCards(before, after);
  const worth = changed.filter((r) => r.state !== "skipped");
  return (worth.length || changed.length > 5 ? worth : changed)
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
    .slice(0, MAX_LINKS)
    .map((r) => ({ key: cardKey(r), code: "job", label: cardName(r) }));
}

async function showChrome() {
  try {
    if (!(await openChrome())) toast.warning("Claude in Chrome did not answer", { description: "Check that the Claude extension is on and signed in. This goes on without it." });
  } catch (err) {
    toast.error("Could not open Chrome", { description: errorText(err) });
  }
}

async function ask(job: ChatJob, before: AskChat, text: string, quote: string, restore: () => void, images: string[] = []) {
  const session = before.session!;
  const turns: AskTurn[] = [...before.turns, { role: "user", text: withQuote(quote, text), ...(images.length && { images }) }];
  const chat: AskChat = { ...before, turns, title: before.title || chatTitle(turns), used: Date.now() };
  const ctl = new AbortController();
  let [said, answer, step, began, timer] = ["", "", "Starting Claude…", false, 0];
  let dir = "";
  let tracker: string | null = null;
  const live = () => set({ live: { chat: chat.id, text: said, step } });
  const say = (now: string) => {
    step = now;
    if (!ctl.signal.aborted) live();
  };
  const stopped = new Promise<never>((_, reject) => ctl.signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true }));
  stopped.catch(() => undefined);
  const finish = async (turn: AskTurn) => {
    const after = await readSkill(dir).catch(() => null);
    const sources = after && tracker !== null ? linksTo(tracker, after.tracker) : [];
    await job.onRan().catch(() => undefined);
    const next = { ...(open.get(chat.id) ?? chat), turns: [...turns, { ...turn, ...(sources.length && { sources }) }], used: Date.now() };
    keep(next);
    void save(job.folder, next, job.onSaved);
  };
  stop = ctl;
  keep(chat);
  writeStored(LAST_KEY, chat.id);
  live();
  try {
    const [files, vault] = await Promise.race([Promise.all([readSkill(), vaultFolder().catch(() => "")]), stopped]);
    ({ dir, tracker } = files);
    if (isDesktop() && wantsChrome(text, inChrome.has(chat.id))) {
      say("Opening Chrome…");
      await Promise.race([showChrome(), stopped]);
      inChrome.add(chat.id);
    }
    say("Thinking…");
    await streamSkill(
      { dir, text: promptOf(text, quote), session, resume: before.turns.length > 0, model: skillChoice.get().model, vault, images },
      (e) => {
        if (!began) void save(job.folder, chat, job.onSaved);
        began = true;
        if (e.type === "text") said += e.text;
        else if (e.type === "file") void job.onRan().catch(() => undefined);
        else if (e.type === "done") answer = e.text;
        else [said, step] = ["", e.text];
        timer ||= window.setTimeout(() => {
          timer = 0;
          live();
        }, PAINT_MS);
      },
      ctl.signal,
    );
    window.clearTimeout(timer);
    await finish({ role: "assistant", text: answer.trim() || said.trim() || "Done." });
    return true;
  } catch (err) {
    window.clearTimeout(timer);
    if (began) await finish({ role: "assistant", text: said.trim() || STOPPED, ...(said.trim() && { truncated: true }) });
    else {
      keep({ ...(open.get(chat.id) ?? chat), turns: before.turns, ...(!before.turns.length && { title: before.title, session: crypto.randomUUID() }) });
      restore();
    }
    if (!ctl.signal.aborted) toast.error("Claude could not finish", { description: errorText(err) });
    return false;
  } finally {
    window.clearTimeout(timer);
    stop = null;
    set({ live: null });
  }
}

export const voyageChat = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => state,
  running: () => !!state.live,
  send: async (job: ChatJob) => {
    const { draft, quote, images, chat } = state;
    const text = draft.trim() || (images.length ? ONLY_IMAGES : "");
    if (!text || state.live) return;
    set({ draft: "", quote: "", images: [] });
    await ask(job, chat, text, quote, () => !state.draft && !state.images.length && state.chat.id === chat.id && set({ draft, quote, images }), images);
  },
  /** Runs one of the buttons in a chat of its own. */
  run: async (job: ChatJob, command: string, title: string) => {
    if (state.live) return;
    const chat = { ...fresh(), title: `${title}, ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}` };
    set({ chat, focus: state.focus + 1 });
    const done = await ask(job, chat, command, "", () => state.chat.id === chat.id && voyageChat.start());
    if (done) toast.success(`${title} is done`, { description: "The answer is in The Voyage." });
  },
  stop: () => stop?.abort(),
  setDraft: (draft: string) => set({ draft }),
  setImages: (images: string[]) => set({ images }),
  attach: (quote: string) => set({ quote, focus: state.focus + 1 }),
  detach: () => set({ quote: "" }),
  /** Puts a command in front of what is in the box, or swaps the one already there. */
  type: (command: string) => {
    const rest = state.draft.trim().replace(/^\/(score|tailor|apply)\b\s*/, "");
    set({ draft: `/${command} ${rest}`, focus: state.focus + 1 });
  },
  lastId: () => readStored<string | null>(LAST_KEY, null),
  cached: (id: string) => open.get(id),
  start: () => {
    writeStored(LAST_KEY, null);
    set({ chat: fresh() });
  },
  show: (saved: AskChat) => {
    const chat = open.get(saved.id) ?? saved;
    writeStored(LAST_KEY, chat.id);
    const cut = chat.turns[chat.turns.length - 1]?.role === "user" && state.live?.chat !== chat.id;
    const shown = cut ? { ...chat, turns: [...chat.turns, { role: "assistant" as const, text: STOPPED }] } : chat;
    open.set(chat.id, shown);
    set({ chat: shown });
  },
  patch: (folder: string, chat: AskChat, fields: Partial<AskChat>, onSaved: () => void) => {
    const next = { ...(open.get(chat.id) ?? chat), ...fields };
    keep(next);
    return save(folder, next, onSaved);
  },
  forget: (id: string) => {
    open.delete(id);
    if (state.live?.chat === id) stop?.abort();
    if (state.chat.id === id) voyageChat.start();
  },
};

export const useVoyageChat = () => useSyncExternalStore(voyageChat.subscribe, voyageChat.get);
export const useVoyageRunning = () => useSyncExternalStore(voyageChat.subscribe, voyageChat.running);
