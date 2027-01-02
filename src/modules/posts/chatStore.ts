import type { SignalFolders } from "./folders";
import { useSyncExternalStore } from "react";
import { toast } from "@/lib/app/toast";
import { streamAi, streamRun } from "@/lib/ai/ai";
import { claudeFor, type AiTaskId } from "@/lib/settings/taskAi";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { offerBrowser } from "@/lib/ai/browserOffer";
import { loadImage, ONLY_IMAGES } from "@/lib/ai/chatImages";
import { recordSteps, type AgentStep } from "@/modules/chat/steps";
import { aborted, createChatBox, dayTitle, paced, withQuestion } from "@/modules/chat/chatBox";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { newChat, SIGNAL_CHATS, type AskChat } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { splitQuote, withQuote } from "@/modules/observatory/quote";
import { readyAnalysis } from "./analysis";
import { withoutCardText } from "./answerCards";
import { applyActions, cardKeys, chatInput, chatPictures, draftRefs, earlierText, parseActions, readCards, readStudio, recentWork, settled, splitReply, type Applied } from "./chatAi";
import { showChrome } from "./chrome";
import { PLATFORM_LABEL, type Platform, type Post } from "./model";
import { INSTAGRAM, type Site } from "./reels/model";
import { followSteps, type NextStep, type RunStep } from "./reels/runs";
import { reelSettings } from "./reels/settings";
import { chatPrompt, followUp, readyRoutine, runPrompt } from "./routine";
import { studiedFor } from "./studied";
import { lessonsOfOthers } from "./studyPrompt";
import type { SyncResult } from "./syncPosts";
import { onClaudeCode, runBasics } from "./viaClaude";

const keysOf = (site: Site) => {
  const own = site === "x" ? "" : `-${site}`;
  return { draft: `luna-posts-chat-draft${own}`, quote: `luna-posts-chat-quote${own}`, last: `luna-posts-chat-last${own}`, images: `luna-posts-chat-images${own}` };
};
const NEEDS_PAGES = /\b(notifications?|mentions?|mentioned|chrome|browser|waiting for|(new|unanswered) (comments?|replies))\b|https?:\/\/([\w-]+\.)*(x|linkedin)\.com\b/i;
const STOPPED = "This stopped before it was done. Ask it to go on, or press Run today to start again.";

export interface LiveReply {
  chat: string;
  text: string;
  steps: AgentStep[];
  saving: boolean;
  writing: boolean;
  step?: string;
  doing?: string;
}

interface RunJob {
  folders: SignalFolders;
  onSaved: () => void;
  onRan: () => Promise<void>;
}

interface TodayJob extends RunJob {
  sync: () => Promise<SyncResult | null>;
}

interface ChatJob extends RunJob {
  ai: AssistantAi | null;
  guides: Record<Platform, string[]>;
  onApplied: (done: Applied) => Promise<void>;
}

const placeOf = (job: RunJob) => ({ folder: job.folders.shared, onSaved: job.onSaved });

const earlierCards = (turns: AskTurn[]) => turns.flatMap((t) => cardKeys(t.sources ?? []));

const visible = (said: string, cards: Post[]) => {
  const { text, held } = withoutCardText(said, cards, true);
  return { text, writing: held };
};

const GONE = /can't go on any more/;

const firstStep = (job: RunJob, said: string, platform: Platform, turns: AskTurn[]): RunStep => ({ text: chatPrompt(job.folders, said, platform, new Date(), turns.length ? earlierText(turns) : ""), resume: false });

const withBrowser =
  (chat: AskChat, ask: string, step: () => RunStep): NextStep =>
  async (_say, _files, signal) => {
    if (chat.mode !== "chat") return step();
    const once = NEEDS_PAGES.test(ask) && (await Promise.race([offerBrowser(chat.id, "This needs the browser", "To read pages on X and LinkedIn in the browser. Without it, Claude answers from your notes.", signal), aborted(signal)]));
    return { ...step(), mode: "chat", ...(once && { once }) };
  };

/** The chat of one site. Each has its own history, and all of them can run at the same time. */
function createSignalChat(site: Site) {
  const fresh = (): AskChat => ({ ...newChat(SIGNAL_CHATS), site, ...(site === INSTAGRAM && { session: crypto.randomUUID() }) });
  const box = createChatBox<LiveReply>(keysOf(site), fresh);
  const { set, keep, save, latest } = box;
  const { get } = box.actions;

  async function askClaude(job: RunJob, task: AiTaskId, before: AskChat, said: string, work: NextStep[], onFailed: () => void, images: string[] = []) {
    const chat = withQuestion(before, said, images);
    const ctl = new AbortController();
    const files = new Set<string>();
    const answers: string[] = [];
    let [text, answer, step, began] = ["", "", "Thinking…", false];
    const earlier = earlierCards(before.turns);
    const steps = recordSteps();
    let [cards, stale]: [Post[], boolean] = [[], true];
    const all = () => [...answers, text.trim()].filter(Boolean).join("\n\n");
    const live = () => {
      set({ live: { chat: chat.id, ...visible(all(), cards), steps: steps.all(), saving: false, step } });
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
      const sources = await draftRefs(job.folders, files);
      const done = await settled(turn.text, sources, earlier);
      await job.onRan().catch(() => undefined);
      box.answer(placeOf(job), chat, { ...turn, ...done, ...steps.kept() });
    };
    box.begin(chat, ctl);
    live();
    try {
      const basics = await runBasics(job.folders, task);
      for (const next of work) {
        const ask = await Promise.race([next(say, files, ctl.signal), stopped]);
        if (!ask) break;
        let heard = false;
        say("Thinking…");
        const go = ({ session = chat.session!, resume = before.turns.length > 0, mode, once, ...ask }: RunStep) => streamRun(
          { ...basics, ...(mode === "make" && claudeFor("signal-film")), text: ask.text, session, resume, images: ask.images ?? images, ...(once && { once }), ...(mode && { mode, reels: reelSettings.get().dir }) },
          (e) => {
            if (!heard) {
              heard = true;
              keep({ ...latest(chat), session, ...(mode && { mode }) });
              void save(job.folders.shared, latest(chat), job.onSaved);
            }
            began = true;
            if (steps.hear(e, text)) text = e.type === "tool" ? "" : text;
            else if (e.type === "text") text += e.text;
            else if (e.type === "file") {
              files.add(e.path);
              stale = true;
            }
            else if (e.type === "done") answer = e.text;
            else if (e.type === "step") [text, step] = ["", e.text];
            paint();
          },
          ctl.signal,
          ...(mode === "chat" ? [chat.id] : []),
        );
        await go(ask).catch((err: unknown) => {
          if (heard || !ask.again || !GONE.test(errorText(err))) throw err;
          return go(ask.again);
        });
        cancel();
        if (answer.trim() || text.trim()) answers.push(answer.trim() || text.trim());
        [text, answer] = ["", ""];
        if (work.length > 1) await job.onRan().catch(() => undefined);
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
    if (site === INSTAGRAM) return;
    if (get().live) return;
    const now = new Date();
    const chat: AskChat = { ...fresh(), session: crypto.randomUUID(), title: dayTitle("Run today", now) };
    set({ chat, focus: get().focus + 1 });
    const prompt: NextStep = async (step) => {
      const made = await readyRoutine(job.folders);
      if (made) toast("The steps are in a note you can change", { description: made });
      step("Syncing your posts and comments…");
      const [work, result] = await Promise.all([recentWork(), job.sync().catch(() => null), showChrome()]);
      step("Looking for what is new…");
      const [items, text] = await Promise.all([readyAnalysis(job.folders, site), studiedFor(job.folders, site)]);
      return { text: runPrompt(job.folders, site, work, now, { result, items }, lessonsOfOthers([{ site, text }])) };
    };
    const done = await askClaude(job, "signal-today", chat, "Run today", [prompt], () => get().chat.id === chat.id && box.actions.start());
    if (done) toast.success(`Today's ${PLATFORM_LABEL[site]} run is ready in The Signal`);
  }

  async function inNewChat(job: RunJob, said: string, steps: NextStep[], task: AiTaskId = "signal-reels") {
    if (get().live) return false;
    const chat: AskChat = { ...fresh(), session: crypto.randomUUID() };
    set({ chat, focus: get().focus + 1 });
    return askClaude(job, task, chat, said, steps, () => get().chat.id === chat.id && box.actions.start());
  }

  async function draft(job: RunJob, said: string, doing: string, work: (signal: AbortSignal) => Promise<AskSource[]>) {
    if (get().live) return false;
    const before = get().chat.session ? fresh() : get().chat;
    const chat = withQuestion(before, said);
    const ctl = new AbortController();
    set({ chat, focus: get().focus + 1 });
    box.begin(chat, ctl);
    set({ live: { chat: chat.id, text: "", steps: [], saving: false, writing: false, doing } });
    try {
      const sources = await Promise.race([work(ctl.signal), aborted(ctl.signal)]);
      const text = `${sources.length} ${sources.length === 1 ? "draft is" : "drafts are"} ready.`;
      await job.onRan().catch(() => undefined);
      box.answer(placeOf(job), chat, { role: "assistant", text, sources });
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

  let checking = false;

  async function send(job: ChatJob) {
    const { quote, images } = get();
    const ask = get().draft.trim() || (images.length ? ONLY_IMAGES : "");
    if (!ask || get().live || checking) return;
    const typed = get().draft;
    const before = get().chat;
    if (before.session || site === INSTAGRAM) {
      const said = withQuote(quote, ask);
      set({ draft: "", quote: "", images: [] });
      const restore = () => get().chat.id === before.id && giveBack(typed, quote, images);
      if (site === INSTAGRAM) await askClaude(job, "signal-reels", before, said, followSteps(job.folders, before, said), restore, images);
      else await askClaude(job, "signal-chat", before, said, [withBrowser(before, ask, () => ({ text: followUp(job.folders, said, site), again: { ...firstStep(job, said, site, before.turns), mode: "chat", session: crypto.randomUUID() } }))], restore, images);
      return;
    }
    const { ai } = job;
    if (!ai) return;
    checking = true;
    set({ draft: "", quote: "", images: [] });
    const onCode = await onClaudeCode(ai).finally(() => (checking = false));
    if (get().live || get().chat.id !== before.id) return giveBack(typed, quote, images);
    if (onCode) {
      const said = withQuote(quote, ask);
      const started: AskChat = { ...before, session: crypto.randomUUID(), mode: "chat" };
      const first = withBrowser(started, ask, () => firstStep(job, said, site, before.turns));
      await askClaude(job, "signal-chat", started, said, [first], () => {
        keep({ ...latest(started), turns: before.turns, session: before.session, mode: before.mode });
        if (get().chat.id === before.id) giveBack(typed, quote, images);
      }, images);
      return;
    }
    const chat = withQuestion(before, withQuote(quote, ask), images);
    const asked = chat.turns;
    const ctl = new AbortController();
    let [text, thinking, truncated] = ["", "", false];
    const earlier = earlierCards(before.turns);
    let cards: Post[] = [];
    const thoughts = (): { steps?: AgentStep[] } => (thinking.trim() ? { steps: [{ kind: "thought", text: thinking.trim() }] } : {});
    const live = (saving = false) => set({ live: { chat: chat.id, ...visible(splitReply(text).shown, cards), steps: [], ...thoughts(), saving: saving || splitReply(text).block !== null } });
    const finish = async (turn: AskTurn) => {
      const done = await settled(turn.text, turn.sources ?? [], earlier);
      box.answer(placeOf(job), chat, { ...turn, ...done });
    };
    const { paint, cancel } = paced(live);
    box.begin(chat, ctl);
    live();
    void save(job.folders.shared, chat, job.onSaved);
    try {
      const [studio, known] = await Promise.all([readStudio(job.folders, site, job.guides[site]), readCards(earlier)]);
      cards = known;
      if (ctl.signal.aborted) throw new DOMException("Stopped", "AbortError");
      const pictures = Object.fromEntries(await Promise.all(chatPictures(asked).map(async (path) => [path, await loadImage(path)] as const)));
      await streamAi(
        chatInput(ai, studio, asked, site, new Date(), pictures),
        (e) => {
          if (e.type === "text") text += e.text;
          else if (e.type === "thinking") thinking += e.text;
          else if (e.type === "done") truncated = e.truncated;
          paint();
        },
        ctl.signal,
      );
      cancel();
      const { shown, block } = splitReply(text);
      if (!shown.trim() && block === null) throw new Error("The AI reply was empty");
      let done: Applied = { changes: [], refs: [], problems: [] };
      if (block !== null) {
        live(true);
        const said = asked.filter((t) => t.role === "user").map((t) => t.text).join("\n");
        try {
          const actions = parseActions(block, site);
          done = await applyActions(actions, studio, said, new Date());
          if (!actions.length) done.problems.push("Nothing in the reply could be saved. Ask again.");
        } catch {
          done.problems.push(truncated ? "The reply was cut off, so nothing was saved. Ask for fewer at once." : "What it wrote could not be read, so nothing was saved. Ask again.");
        }
      }
      if (done.changes.length) await job.onApplied(done).catch(() => undefined);
      await finish({ role: "assistant", text: shown.trim() || (done.refs.length ? "Done." : "Nothing was saved."), ...thoughts(), ...(truncated && { truncated }), ...(done.refs.length && { sources: done.refs }) });
      if (done.problems.length) toast.error("Not everything was saved", { description: [...new Set(done.problems)].join(" ") });
    } catch (err) {
      const partial = splitReply(text).shown.trim();
      if (ctl.signal.aborted && partial) await finish({ role: "assistant", text: partial, ...thoughts(), truncated: true });
      else {
        keep({ ...latest(chat), turns: before.turns });
        if (before.turns.length) void save(job.folders.shared, latest(chat), job.onSaved);
        if (get().chat.id === chat.id) giveBack(typed, quote, images);
        if (!ctl.signal.aborted) toast.error("Could not ask the AI", { description: errorText(err) });
      }
    } finally {
      cancel();
      box.end();
    }
  }

  const chat = {
    ...box.actions,
    send,
    run,
    /** Runs these steps in a chat of their own. */
    work: inNewChat,
    draft,
    running: () => (get().live ? (get().live.step ? "run" : "chat") : null),
    /** Shows a saved chat. A question that never got its answer goes back into the box. */
    show: (saved: AskChat) => {
      const chat: AskChat = { ...latest(saved), site };
      const last = chat.turns[chat.turns.length - 1];
      box.remember(chat.id);
      if (last?.role !== "user" || get().live?.chat === chat.id) return box.shows(chat);
      if (chat.session) return box.shows({ ...chat, turns: [...chat.turns, { role: "assistant", text: STOPPED }] });
      const { quote, text } = splitQuote(last.text);
      box.shows({ ...chat, turns: chat.turns.slice(0, -1) });
      giveBack(text === ONLY_IMAGES ? "" : text, quote, last.images ?? []);
    },
  };

  return chat;
}

export const signalChats: Record<Site, ReturnType<typeof createSignalChat>> = { x: createSignalChat("x"), linkedin: createSignalChat("linkedin"), instagram: createSignalChat(INSTAGRAM) };

export const useSignalRunning = (site: Site) => useSyncExternalStore(signalChats[site].subscribe, signalChats[site].running);
export const useSignalChat = (site: Site) => useSyncExternalStore(signalChats[site].subscribe, signalChats[site].get);
