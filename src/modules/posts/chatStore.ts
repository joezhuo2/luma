import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { streamAi, streamRun } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { offerBrowser } from "@/lib/ai/browserOffer";
import { cleanImages, loadImage, ONLY_IMAGES } from "@/lib/ai/chatImages";
import { readStored, writeStored } from "@/lib/data/stored";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { chatTitle, newChat, saveChat, SIGNAL_CHATS, type AskChat } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { splitQuote, withQuote } from "@/modules/observatory/quote";
import { readyAnalysis } from "./analysis";
import { withoutCardText } from "./answerCards";
import { applyActions, cardKeys, chatInput, chatPictures, chatRunPrompt, draftRefs, parseActions, readCards, readStudio, recentWork, settled, splitReply, type Applied } from "./chatAi";
import { showChrome } from "./chrome";
import type { Post } from "./model";
import { INSTAGRAM, type Site } from "./reels/model";
import { followSteps, type NextStep } from "./reels/runs";
import { reelSettings } from "./reels/settings";
import { followUp, readyRoutine, runPrompt, vaultFolder } from "./routine";
import { projectFolders } from "./settings";
import type { SyncResult } from "./syncPosts";
import { askInVault, onClaudeCode } from "./viaClaude";

const DRAFT_KEY = "luna-posts-chat-draft";
const QUOTE_KEY = "luna-posts-chat-quote";
const LAST_KEY = "luna-posts-chat-last";
const IMAGES_KEY = "luna-posts-chat-images";
const NEEDS_PAGES = /\b(notifications?|mentions?|mentioned|chrome|browser|waiting for|(new|unanswered) (comments?|replies))\b|https?:\/\/([\w-]+\.)*(x|linkedin)\.com\b/i;
const PAINT_MS = 60;
const STOPPED = "This stopped before it was done. Ask it to go on, or press Run today to start again.";

export interface LiveReply {
  chat: string;
  text: string;
  thinking: string;
  saving: boolean;
  writing: boolean;
  step?: string;
  doing?: string;
}

interface ChatState {
  chat: AskChat;
  live: LiveReply | null;
  draft: string;
  quote: string;
  images: string[];
  focus: number;
}

export interface RunJob {
  folder: string;
  onSaved: () => void;
  onRan: () => Promise<void>;
}

export interface TodayJob extends RunJob {
  sync: () => Promise<SyncResult | null>;
}

export interface ChatJob extends RunJob {
  ai: AssistantAi | null;
  guides: string[];
  platform: Site;
  onApplied: (done: Applied) => Promise<void>;
}

const fresh = () => newChat(SIGNAL_CHATS);

let state: ChatState = { chat: fresh(), live: null, draft: readStored(DRAFT_KEY, ""), quote: readStored(QUOTE_KEY, ""), images: cleanImages(readStored<unknown>(IMAGES_KEY, [])), focus: 0 };
let stop: AbortController | null = null;
const listeners = new Set<() => void>();
const open = new Map<string, AskChat>();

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

const earlierCards = (turns: AskTurn[]) => turns.flatMap((t) => cardKeys(t.sources ?? []));

const visible = (said: string, cards: Post[]) => {
  const { text, held } = withoutCardText(said, cards, true);
  return { text, writing: held };
};

async function askClaude(job: RunJob, before: AskChat, said: string, steps: NextStep[], onFailed: () => void, images: string[] = []) {
  const asked: AskTurn[] = [...before.turns, { role: "user", text: said, ...(images.length && { images }) }];
  const chat: AskChat = { ...before, turns: asked, title: before.title || chatTitle(asked), used: Date.now() };
  const ctl = new AbortController();
  const files = new Set<string>();
  const answers: string[] = [];
  let [text, answer, step, began, timer] = ["", "", "Thinking…", false, 0];
  const earlier = earlierCards(before.turns);
  let [cards, stale]: [Post[], boolean] = [[], true];
  const all = () => [...answers, text.trim()].filter(Boolean).join("\n\n");
  const live = () => {
    set({ live: { chat: chat.id, ...visible(all(), cards), thinking: "", saving: false, step } });
    if (!stale || !all()) return;
    stale = false;
    void readCards([...earlier, ...files]).then((read) => {
      cards = read;
      if (stop === ctl) live();
    });
  };
  const stopped = new Promise<never>((_, reject) => ctl.signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true }));
  stopped.catch(() => undefined);
  const say = (now: string) => {
    if (ctl.signal.aborted) return;
    step = now;
    live();
  };
  const finish = async (turn: AskTurn) => {
    const sources = await draftRefs(job.folder, files);
    const done = await settled(turn.text, sources, earlier);
    await job.onRan().catch(() => undefined);
    const next = { ...(open.get(chat.id) ?? chat), turns: [...asked, { ...turn, ...done }], used: Date.now() };
    keep(next);
    void save(job.folder, next, job.onSaved);
  };
  stop = ctl;
  keep(chat);
  writeStored(LAST_KEY, chat.id);
  live();
  try {
    const dir = await vaultFolder();
    for (const next of steps) {
      const ask = await Promise.race([next(say, files), stopped]);
      if (!ask) break;
      const { session = chat.session!, resume = before.turns.length > 0, mode } = ask;
      let heard = false;
      say("Thinking…");
      await streamRun(
        { dir, folder: job.folder, text: ask.text, session, resume, projects: projectFolders.get(), images, ...(mode && { mode, reels: reelSettings.get().dir }) },
        (e) => {
          if (!heard) {
            heard = true;
            keep({ ...(open.get(chat.id) ?? chat), session, ...(mode && { mode }) });
            void save(job.folder, open.get(chat.id)!, job.onSaved);
          }
          began = true;
          if (e.type === "text") text += e.text;
          else if (e.type === "file") {
            files.add(e.path);
            stale = true;
          }
          else if (e.type === "done") answer = e.text;
          else [text, step] = ["", e.text];
          timer ||= window.setTimeout(() => {
            timer = 0;
            live();
          }, PAINT_MS);
        },
        ctl.signal,
      );
      window.clearTimeout(timer);
      timer = 0;
      if (answer.trim() || text.trim()) answers.push(answer.trim() || text.trim());
      [text, answer] = ["", ""];
      if (steps.length > 1) await job.onRan().catch(() => undefined);
    }
    await finish({ role: "assistant", text: all() || "Done." });
    return true;
  } catch (err) {
    window.clearTimeout(timer);
    if (began) await finish({ role: "assistant", text: all() || STOPPED, ...(all() && { truncated: true }) });
    else {
      keep(before);
      onFailed();
    }
    if (!ctl.signal.aborted) toast.error("Claude could not finish", { description: errorText(err) });
    return false;
  } finally {
    window.clearTimeout(timer);
    stop = null;
    set({ live: null });
  }
}

async function run(job: TodayJob) {
  if (state.live) return;
  const now = new Date();
  const chat: AskChat = { ...fresh(), session: crypto.randomUUID(), title: `Run today, ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}` };
  set({ chat, focus: state.focus + 1 });
  const prompt: NextStep = async (step) => {
    const made = await readyRoutine(job.folder);
    if (made) toast("The steps are in a note you can change", { description: made });
    step("Syncing your posts and comments…");
    const [work, result] = await Promise.all([recentWork(), job.sync().catch(() => null), showChrome()]);
    step("Looking for what is new…");
    return { text: runPrompt(job.folder, work, now, { result, items: await readyAnalysis(job.folder) }) };
  };
  const done = await askClaude(job, chat, "Run today", [prompt], () => state.chat.id === chat.id && signalChat.start());
  if (done) toast.success("Today's run is ready in The Signal");
}

async function reels(job: RunJob, said: string, steps: NextStep[]) {
  if (state.live) return false;
  const chat: AskChat = { ...fresh(), site: INSTAGRAM, session: crypto.randomUUID() };
  set({ chat, focus: state.focus + 1 });
  return askClaude(job, chat, said, steps, () => state.chat.id === chat.id && signalChat.start());
}

async function draft(job: RunJob, said: string, doing: string, work: (signal: AbortSignal) => Promise<AskSource[]>) {
  if (state.live) return false;
  const before = state.chat.session ? fresh() : state.chat;
  const asked: AskTurn[] = [...before.turns, { role: "user", text: said }];
  const chat: AskChat = { ...before, turns: asked, title: before.title || chatTitle(asked), used: Date.now() };
  const ctl = new AbortController();
  stop = ctl;
  set({ chat, focus: state.focus + 1 });
  open.set(chat.id, chat);
  writeStored(LAST_KEY, chat.id);
  set({ live: { chat: chat.id, text: "", thinking: "", saving: false, writing: false, doing } });
  try {
    const sources = await Promise.race([work(ctl.signal), aborted(ctl.signal)]);
    const text = `${sources.length} ${sources.length === 1 ? "draft is" : "drafts are"} ready.`;
    const next: AskChat = { ...(open.get(chat.id) ?? chat), turns: [...asked, { role: "assistant", text, sources }], used: Date.now() };
    await job.onRan().catch(() => undefined);
    keep(next);
    void save(job.folder, next, job.onSaved);
    return true;
  } catch (err) {
    keep({ ...(open.get(chat.id) ?? chat), turns: before.turns });
    if (!ctl.signal.aborted) toast.error("Could not draft posts", { description: errorText(err) });
    return false;
  } finally {
    stop = null;
    set({ live: null });
  }
}

const giveBack = (draft: string, quote: string, images: string[]) => {
  if (!state.draft && !state.images.length) set({ draft, quote, images });
};

const aborted = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true }));

async function send(job: ChatJob) {
  const { quote, images } = state;
  const ask = state.draft.trim() || (images.length ? ONLY_IMAGES : "");
  if (!ask || state.live) return;
  const typed = state.draft;
  const { platform } = job;
  const before: AskChat = platform === INSTAGRAM ? (state.chat.site ? state.chat : { ...fresh(), site: INSTAGRAM, session: crypto.randomUUID() }) : state.chat.site ? fresh() : state.chat;
  if (before.id !== state.chat.id) set({ chat: before });
  if (before.session || platform === INSTAGRAM) {
    const said = withQuote(quote, ask);
    set({ draft: "", quote: "", images: [] });
    await askClaude(job, before, said, platform === INSTAGRAM ? followSteps(job.folder, before, said) : [async () => ({ text: followUp(job.folder, said) })], () => state.chat.id === before.id && giveBack(typed, quote, images), images);
    return;
  }
  const { ai } = job;
  if (!ai) return;
  const asked: AskTurn[] = [...before.turns, { role: "user", text: withQuote(quote, ask), ...(images.length && { images }) }];
  const chat: AskChat = { ...before, turns: asked, title: before.title || chatTitle(asked), used: Date.now() };
  const ctl = new AbortController();
  let [text, thinking, doing, truncated, timer] = ["", "", "", false, 0];
  const earlier = earlierCards(before.turns);
  let cards: Post[] = [];
  const live = (saving = false) => set({ live: { chat: chat.id, ...visible(splitReply(text).shown, cards), thinking, saving: saving || splitReply(text).block !== null, ...(doing && { doing }) } });
  const finish = async (turn: AskTurn) => {
    const done = await settled(turn.text, turn.sources ?? [], earlier);
    const now = open.get(chat.id) ?? chat;
    const next = { ...now, turns: [...asked, { ...turn, ...done }], used: Date.now() };
    keep(next);
    void save(job.folder, next, job.onSaved);
  };
  stop = ctl;
  keep(chat);
  writeStored(LAST_KEY, chat.id);
  set({ draft: "", quote: "", images: [] });
  live();
  void save(job.folder, chat, job.onSaved);
  try {
    const [studio, known] = await Promise.all([readStudio(job.folder, job.guides), readCards(earlier)]);
    cards = known;
    if (ctl.signal.aborted) throw new DOMException("Stopped", "AbortError");
    const paint = () => {
      timer ||= window.setTimeout(() => {
        timer = 0;
        live();
      }, PAINT_MS);
    };
    if (await onClaudeCode(ai)) {
      const once = NEEDS_PAGES.test(ask) && (await Promise.race([offerBrowser(chat.id, "This needs the browser", "To read pages on X and LinkedIn in your Chrome. Without it, Claude answers from your notes.", ctl.signal), aborted(ctl.signal)]));
      doing = "Thinking…";
      live();
      const answer = await askInVault({
        mode: "chat",
        folder: job.folder,
        text: chatRunPrompt(studio, asked, platform, new Date()),
        images: chatPictures(asked),
        onEvent: (e) => {
          if (e.type === "text") text += e.text;
          else if (e.type === "step") [text, doing] = ["", e.text];
          paint();
        },
        signal: ctl.signal,
        chat: chat.id,
        ...(once && { once }),
      });
      text = answer || text;
    } else {
      const pictures = Object.fromEntries(await Promise.all(chatPictures(asked).map(async (path) => [path, await loadImage(path)] as const)));
      await streamAi(
        chatInput(ai, studio, asked, platform, new Date(), pictures),
        (e) => {
          if (e.type === "text") text += e.text;
          else if (e.type === "thinking") thinking += e.text;
          else if (e.type === "done") truncated = e.truncated;
          paint();
        },
        ctl.signal,
      );
    }
    window.clearTimeout(timer);
    const { shown, block } = splitReply(text);
    if (!shown.trim() && block === null) throw new Error("The AI reply was empty");
    let done: Applied = { changes: [], refs: [], problems: [] };
    if (block !== null) {
      live(true);
      const said = asked.filter((t) => t.role === "user").map((t) => t.text).join("\n");
      try {
        const actions = parseActions(block, platform);
        done = await applyActions(actions, studio, said, new Date());
        if (!actions.length) done.problems.push("Nothing in the reply could be saved. Ask again.");
      } catch {
        done.problems.push(truncated ? "The reply was cut off, so nothing was saved. Ask for fewer at once." : "What it wrote could not be read, so nothing was saved. Ask again.");
      }
    }
    if (done.changes.length) await job.onApplied(done).catch(() => undefined);
    await finish({ role: "assistant", text: shown.trim() || (done.refs.length ? "Done." : "Nothing was saved."), ...(thinking && { thinking }), ...(truncated && { truncated }), ...(done.refs.length && { sources: done.refs }) });
    if (done.problems.length) toast.error("Not everything was saved", { description: [...new Set(done.problems)].join(" ") });
  } catch (err) {
    const partial = splitReply(text).shown.trim();
    if (ctl.signal.aborted && partial) await finish({ role: "assistant", text: partial, ...(thinking && { thinking }), truncated: true });
    else {
      keep({ ...(open.get(chat.id) ?? chat), turns: before.turns });
      if (before.turns.length) void save(job.folder, { ...chat, turns: before.turns }, job.onSaved);
      if (state.chat.id === chat.id) giveBack(typed, quote, images);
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
  run,
  reels,
  draft,
  running: () => (state.live ? (state.live.step ? "run" : "chat") : null),
  stop: () => stop?.abort(),
  setDraft: (draft: string) => set({ draft }),
  setImages: (images: string[]) => set({ images }),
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
    if (chat.session) return keepShown({ ...chat, turns: [...chat.turns, { role: "assistant", text: STOPPED }] });
    const { quote, text } = splitQuote(last.text);
    keepShown({ ...chat, turns: chat.turns.slice(0, -1) });
    giveBack(text === ONLY_IMAGES ? "" : text, quote, last.images ?? []);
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

export const useSignalRunning = () => useSyncExternalStore(signalChat.subscribe, signalChat.running);
export const useSignalChat = () => useSyncExternalStore(signalChat.subscribe, signalChat.get);
