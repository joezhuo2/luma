import { useSyncExternalStore } from "react";
import { toast } from "@/lib/app/toast";
import { offerBrowser } from "@/lib/ai/browserOffer";
import { ONLY_IMAGES } from "@/lib/ai/chatImages";
import { recordSteps, type AgentStep } from "@/modules/chat/steps";
import { aborted, createChatBox, dayTitle, paced, withQuestion } from "@/modules/chat/chatBox";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { newChat, VOYAGE_CHATS, type AskChat } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { withQuote } from "@/modules/observatory/quote";
import { claudeFor, type AiTaskId } from "@/lib/settings/taskAi";
import { readSkill, skillPlace, streamSkill } from "./skill";
import { cardKey, cardName, changedCards } from "./tracker";

const KEYS = { draft: "luna-jobs-chat-draft", quote: "luna-jobs-chat-quote", last: "luna-jobs-chat-last", images: "luna-jobs-chat-images" };
const MAX_LINKS = 30;
const FILLS = /^\/apply\b|\b(apply (to|for)|fill (in|out|the))\b/i;
const taskOf = (text: string): AiTaskId => (/^\/(linkedin-)?search\b/i.test(text) ? "voyage-search" : /^\/(apply|tailor|cover-letter)\b/i.test(text) ? "voyage-apply" : "voyage-chat");
const STOPPED = "This stopped before it was done. Ask it to go on, or start again.";

interface LiveReply {
  chat: string;
  text: string;
  step: string;
  steps: AgentStep[];
}

export interface ChatJob {
  folder: string;
  onSaved: () => void;
  onRan: () => Promise<unknown>;
}

const fresh = (): AskChat => ({ ...newChat(VOYAGE_CHATS), session: crypto.randomUUID() });

const box = createChatBox<LiveReply>(KEYS, fresh);
const { set, keep, save, latest } = box;
const { get } = box.actions;

/** A command has to come first for Claude Code to run it, so the posting asked about goes behind it. */
const promptOf = (said: string, quote: string) => (said.startsWith("/") && quote ? `${said}\n\nThe posting:\n${quote}` : withQuote(quote, said));

export function linksTo(before: string, after: string): AskSource[] {
  const changed = changedCards(before, after);
  const worth = changed.filter((r) => r.state !== "skipped");
  return (worth.length || changed.length > 5 ? worth : changed)
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
    .slice(0, MAX_LINKS)
    .map((r) => ({ key: cardKey(r), code: "job", label: cardName(r) }));
}

async function ask(job: ChatJob, before: AskChat, text: string, quote: string, restore: () => void, images: string[] = []) {
  const session = before.session!;
  const chat = withQuestion(before, withQuote(quote, text), images);
  const ctl = new AbortController();
  let [said, answer, step, began] = ["", "", "Starting Claude…", false];
  const steps = recordSteps();
  let dir = "";
  let tracker: string | null = null;
  const live = () => set({ live: { chat: chat.id, text: said, step, steps: steps.all() } });
  const say = (now: string) => {
    step = now;
    if (!ctl.signal.aborted) live();
  };
  const stopped = aborted(ctl.signal);
  const { paint, cancel } = paced(live);
  const finish = async (turn: AskTurn) => {
    const after = await readSkill(dir).catch(() => null);
    const sources = after && tracker !== null ? linksTo(tracker, after.tracker) : [];
    await job.onRan().catch(() => undefined);
    box.answer(job, chat, { ...turn, ...steps.kept(), ...(sources.length && { sources }) });
  };
  box.begin(chat, ctl);
  live();
  try {
    const [files, place] = await Promise.race([Promise.all([readSkill(), skillPlace()]), stopped]);
    ({ dir, tracker } = files);
    const once = FILLS.test(text) && (await Promise.race([offerBrowser(chat.id, "Apply needs the browser", "To fill in the forms in the browser. Without it, Claude does the rest.", ctl.signal), stopped]));
    say("Thinking…");
    await streamSkill(
      { dir, text: promptOf(text, quote), session, resume: before.turns.length > 0, ...claudeFor(taskOf(text)), fill: claudeFor("voyage-forms").model, write: claudeFor("voyage-apply").model, ...place, images, ...(once && { once }) },
      (e) => {
        if (!began) void save(job.folder, chat, job.onSaved);
        began = true;
        if (steps.hear(e, said)) said = e.type === "tool" ? "" : said;
        else if (e.type === "text") said += e.text;
        else if (e.type === "file") void job.onRan().catch(() => undefined);
        else if (e.type === "done") answer = e.text;
        else if (e.type === "step") [said, step] = ["", e.text];
        paint();
      },
      ctl.signal,
      chat.id,
    );
    cancel();
    await finish({ role: "assistant", text: answer.trim() || said.trim() || "Done." });
    return true;
  } catch (err) {
    cancel();
    if (began) await finish({ role: "assistant", text: said.trim() || STOPPED, ...(said.trim() && { truncated: true }) });
    else {
      keep({ ...latest(chat), turns: before.turns, ...(!before.turns.length && { title: before.title, session: crypto.randomUUID() }) });
      restore();
    }
    if (!ctl.signal.aborted) toast.error("Claude could not finish", { description: errorText(err) });
    return false;
  } finally {
    cancel();
    box.end();
  }
}

export const voyageChat = {
  ...box.actions,
  running: () => !!get().live,
  send: async (job: ChatJob) => {
    const { draft, quote, images, chat } = get();
    const text = draft.trim() || (images.length ? ONLY_IMAGES : "");
    if (!text || get().live) return;
    set({ draft: "", quote: "", images: [] });
    await ask(job, chat, text, quote, () => !get().draft && !get().images.length && get().chat.id === chat.id && set({ draft, quote, images }), images);
  },
  /** Runs one of the buttons in a chat of its own. */
  run: async (job: ChatJob, command: string, title: string) => {
    if (get().live) return;
    const chat = { ...fresh(), title: dayTitle(title) };
    set({ chat, focus: get().focus + 1 });
    const done = await ask(job, chat, command, "", () => get().chat.id === chat.id && voyageChat.start());
    if (done) toast.success(`${title} is done`, { description: "The answer is in The Voyage." });
  },
  /** Puts a command in front of what is in the box, or swaps the one already there. */
  type: (command: string) => {
    const rest = get().draft.trim().replace(/^\/(score|tailor|apply)\b\s*/, "");
    set({ draft: `/${command} ${rest}`, focus: get().focus + 1 });
  },
  show: (saved: AskChat) => {
    const chat = latest(saved);
    box.remember(chat.id);
    const cut = chat.turns[chat.turns.length - 1]?.role === "user" && get().live?.chat !== chat.id;
    box.shows(cut ? { ...chat, turns: [...chat.turns, { role: "assistant", text: STOPPED }] } : chat);
  },
};

export const useVoyageChat = () => useSyncExternalStore(voyageChat.subscribe, voyageChat.get);
export const useVoyageRunning = () => useSyncExternalStore(voyageChat.subscribe, voyageChat.running);
