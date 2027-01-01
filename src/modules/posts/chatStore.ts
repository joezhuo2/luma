import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { streamAi, streamRun } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { offerBrowser } from "@/lib/ai/browserOffer";
import { loadImage, ONLY_IMAGES } from "@/lib/ai/chatImages";
import { aborted, createChatBox, dayTitle, paced, withQuestion } from "@/modules/chat/chatBox";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { newChat, SIGNAL_CHATS, type AskChat } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { splitQuote, withQuote } from "@/modules/observatory/quote";
import { readyAnalysis } from "./analysis";
import { withoutCardText } from "./answerCards";
import { applyActions, cardKeys, chatInput, chatPictures, chatRunPrompt, draftRefs, parseActions, readCards, readStudio, recentWork, settled, splitReply, type Applied } from "./chatAi";
import { showChrome } from "./chrome";
import { PLATFORMS, type Post } from "./model";
import { INSTAGRAM, type Site } from "./reels/model";
import { followSteps, type NextStep } from "./reels/runs";
import { reelSettings } from "./reels/settings";
import { followUp, readyRoutine, runPrompt, vaultFolder } from "./routine";
import { studiedFor } from "./studied";
import { lessonsOfOthers } from "./studyPrompt";
import { projectFolders } from "./settings";
import type { SyncResult } from "./syncPosts";
import { askInVault, onClaudeCode } from "./viaClaude";

const KEYS = { draft: "luna-posts-chat-draft", quote: "luna-posts-chat-quote", last: "luna-posts-chat-last", images: "luna-posts-chat-images" };
const NEEDS_PAGES = /\b(notifications?|mentions?|mentioned|chrome|browser|waiting for|(new|unanswered) (comments?|replies))\b|https?:\/\/([\w-]+\.)*(x|linkedin)\.com\b/i;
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

interface RunJob {
  folder: string;
  onSaved: () => void;
  onRan: () => Promise<void>;
}

interface TodayJob extends RunJob {
  sync: () => Promise<SyncResult | null>;
}

interface ChatJob extends RunJob {
  ai: AssistantAi | null;
  guides: string[];
  platform: Site;
  onApplied: (done: Applied) => Promise<void>;
}

const fresh = () => newChat(SIGNAL_CHATS);

const box = createChatBox<LiveReply>(KEYS, fresh);
const { set, keep, save, latest } = box;
const { get } = box.actions;

const earlierCards = (turns: AskTurn[]) => turns.flatMap((t) => cardKeys(t.sources ?? []));

const visible = (said: string, cards: Post[]) => {
  const { text, held } = withoutCardText(said, cards, true);
  return { text, writing: held };
};

async function askClaude(job: RunJob, before: AskChat, said: string, steps: NextStep[], onFailed: () => void, images: string[] = []) {
  const chat = withQuestion(before, said, images);
  const ctl = new AbortController();
  const files = new Set<string>();
  const answers: string[] = [];
  let [text, answer, step, began] = ["", "", "Thinking…", false];
  const earlier = earlierCards(before.turns);
  let [cards, stale]: [Post[], boolean] = [[], true];
  const all = () => [...answers, text.trim()].filter(Boolean).join("\n\n");
  const live = () => {
    set({ live: { chat: chat.id, ...visible(all(), cards), thinking: "", saving: false, step } });
    if (!stale || !all()) return;
    stale = false;
    void readCards([...earlier, ...files]).then((read) => {
      cards = read;
      if (box.runs(ctl)) live();
    });
  };
  const stopped = aborted(ctl.signal);
  const { paint, cancel } = paced(live);
  const say = (now: string) => {
    if (ctl.signal.aborted) return;
    step = now;
    live();
  };
  const finish = async (turn: AskTurn) => {
    const sources = await draftRefs(job.folder, files);
    const done = await settled(turn.text, sources, earlier);
    await job.onRan().catch(() => undefined);
    box.answer(job, chat, { ...turn, ...done });
  };
  box.begin(chat, ctl);
  live();
  try {
    const dir = await vaultFolder();
    for (const next of steps) {
      const ask = await Promise.race([next(say, files, ctl.signal), stopped]);
      if (!ask) break;
      const { session = chat.session!, resume = before.turns.length > 0, mode } = ask;
      let heard = false;
      say("Thinking…");
      await streamRun(
        { dir, folder: job.folder, text: ask.text, session, resume, projects: projectFolders.get(), images: ask.images ?? images, ...(mode && { mode, reels: reelSettings.get().dir }) },
        (e) => {
          if (!heard) {
            heard = true;
            keep({ ...latest(chat), session, ...(mode && { mode }) });
            void save(job.folder, latest(chat), job.onSaved);
          }
          began = true;
          if (e.type === "text") text += e.text;
          else if (e.type === "file") {
            files.add(e.path);
            stale = true;
          }
          else if (e.type === "done") answer = e.text;
          else [text, step] = ["", e.text];
          paint();
        },
        ctl.signal,
      );
      cancel();
      if (answer.trim() || text.trim()) answers.push(answer.trim() || text.trim());
      [text, answer] = ["", ""];
      if (steps.length > 1) await job.onRan().catch(() => undefined);
    }
    await finish({ role: "assistant", text: all() || "Done." });
    return true;
  } catch (err) {
    cancel();
    if (began) await finish({ role: "assistant", text: all() || STOPPED, ...(all() && { truncated: true }) });
    else {
      keep(before);
      onFailed();
    }
    if (!ctl.signal.aborted) toast.error("Claude could not finish", { description: errorText(err) });
    return false;
  } finally {
    cancel();
    box.end();
  }
}

async function run(job: TodayJob) {
  if (get().live) return;
  const now = new Date();
  const chat: AskChat = { ...fresh(), session: crypto.randomUUID(), title: dayTitle("Run today", now) };
  set({ chat, focus: get().focus + 1 });
  const prompt: NextStep = async (step) => {
    const made = await readyRoutine(job.folder);
    if (made) toast("The steps are in a note you can change", { description: made });
    step("Syncing your posts and comments…");
    const [work, result] = await Promise.all([recentWork(), job.sync().catch(() => null), showChrome()]);
    step("Looking for what is new…");
    const [items, ...studied] = await Promise.all([readyAnalysis(job.folder), ...PLATFORMS.map(async (site) => ({ site, text: await studiedFor(job.folder, site) }))]);
    return { text: runPrompt(job.folder, work, now, { result, items }, lessonsOfOthers(studied)) };
  };
  const done = await askClaude(job, chat, "Run today", [prompt], () => get().chat.id === chat.id && signalChat.start());
  if (done) toast.success("Today's run is ready in The Signal");
}

async function inNewChat(job: RunJob, said: string, steps: NextStep[], site?: typeof INSTAGRAM) {
  if (get().live) return false;
  const chat: AskChat = { ...fresh(), ...(site && { site }), session: crypto.randomUUID() };
  set({ chat, focus: get().focus + 1 });
  return askClaude(job, chat, said, steps, () => get().chat.id === chat.id && signalChat.start());
}

async function draft(job: RunJob, said: string, doing: string, work: (signal: AbortSignal) => Promise<AskSource[]>) {
  if (get().live) return false;
  const before = get().chat.session ? fresh() : get().chat;
  const chat = withQuestion(before, said);
  const ctl = new AbortController();
  set({ chat, focus: get().focus + 1 });
  box.begin(chat, ctl);
  set({ live: { chat: chat.id, text: "", thinking: "", saving: false, writing: false, doing } });
  try {
    const sources = await Promise.race([work(ctl.signal), aborted(ctl.signal)]);
    const text = `${sources.length} ${sources.length === 1 ? "draft is" : "drafts are"} ready.`;
    await job.onRan().catch(() => undefined);
    box.answer(job, chat, { role: "assistant", text, sources });
    return true;
  } catch (err) {
    keep({ ...latest(chat), turns: before.turns });
    if (!ctl.signal.aborted) toast.error("Could not draft posts", { description: errorText(err) });
    return false;
  } finally {
    box.end();
  }
}

const giveBack = (draft: string, quote: string, images: string[]) => {
  if (!get().draft && !get().images.length) set({ draft, quote, images });
};

async function send(job: ChatJob) {
  const { quote, images } = get();
  const ask = get().draft.trim() || (images.length ? ONLY_IMAGES : "");
  if (!ask || get().live) return;
  const typed = get().draft;
  const { platform } = job;
  const before: AskChat = platform === INSTAGRAM ? (get().chat.site ? get().chat : { ...fresh(), site: INSTAGRAM, session: crypto.randomUUID() }) : get().chat.site ? fresh() : get().chat;
  if (before.id !== get().chat.id) set({ chat: before });
  if (before.session || platform === INSTAGRAM) {
    const said = withQuote(quote, ask);
    set({ draft: "", quote: "", images: [] });
    await askClaude(job, before, said, platform === INSTAGRAM ? followSteps(job.folder, before, said) : [async () => ({ text: followUp(job.folder, said) })], () => get().chat.id === before.id && giveBack(typed, quote, images), images);
    return;
  }
  const { ai } = job;
  if (!ai) return;
  const chat = withQuestion(before, withQuote(quote, ask), images);
  const asked = chat.turns;
  const ctl = new AbortController();
  let [text, thinking, doing, truncated] = ["", "", "", false];
  const earlier = earlierCards(before.turns);
  let cards: Post[] = [];
  const live = (saving = false) => set({ live: { chat: chat.id, ...visible(splitReply(text).shown, cards), thinking, saving: saving || splitReply(text).block !== null, ...(doing && { doing }) } });
  const finish = async (turn: AskTurn) => {
    const done = await settled(turn.text, turn.sources ?? [], earlier);
    box.answer(job, chat, { ...turn, ...done });
  };
  const { paint, cancel } = paced(live);
  box.begin(chat, ctl);
  set({ draft: "", quote: "", images: [] });
  live();
  void save(job.folder, chat, job.onSaved);
  try {
    const [studio, known] = await Promise.all([readStudio(job.folder, job.guides), readCards(earlier)]);
    cards = known;
    if (ctl.signal.aborted) throw new DOMException("Stopped", "AbortError");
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
    cancel();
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
      keep({ ...latest(chat), turns: before.turns });
      if (before.turns.length) void save(job.folder, latest(chat), job.onSaved);
      if (get().chat.id === chat.id) giveBack(typed, quote, images);
      if (!ctl.signal.aborted) toast.error("Could not ask the AI", { description: errorText(err) });
    }
  } finally {
    cancel();
    box.end();
  }
}

export const signalChat = {
  ...box.actions,
  send,
  run,
  reels: (job: RunJob, said: string, steps: NextStep[]) => inNewChat(job, said, steps, INSTAGRAM),
  posts: (job: RunJob, said: string, steps: NextStep[]) => inNewChat(job, said, steps),
  draft,
  running: () => (get().live ? (get().live.step ? "run" : "chat") : null),
  /** Shows a saved chat. A question that never got its answer goes back into the box. */
  show: (saved: AskChat) => {
    const chat = latest(saved);
    const last = chat.turns[chat.turns.length - 1];
    box.remember(chat.id);
    if (last?.role !== "user" || get().live?.chat === chat.id) return box.shows(chat);
    if (chat.session) return box.shows({ ...chat, turns: [...chat.turns, { role: "assistant", text: STOPPED }] });
    const { quote, text } = splitQuote(last.text);
    box.shows({ ...chat, turns: chat.turns.slice(0, -1) });
    giveBack(text === ONLY_IMAGES ? "" : text, quote, last.images ?? []);
  },
};

export const useSignalRunning = () => useSyncExternalStore(signalChat.subscribe, signalChat.running);
export const useSignalChat = () => useSyncExternalStore(signalChat.subscribe, signalChat.get);
