import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTasks } from "@/contexts/AppContext";
import { useCapture, type Captured } from "@/hooks/useCapture";
import { calendarEventsQuery } from "@/hooks/useGoogleCalendar";
import { useTodayActions } from "@/modules/taskbar/useToday";
import { askAi, parseJsonReply, streamAi } from "@/lib/ai/ai";
import { answerInput, checkQuery, cited, fitFacts, planInput, type Turn } from "@/lib/ai/askLife";
import { browserDesk } from "@/lib/ai/claudeBrowser";
import { NO_ASSISTANT, assistantAi } from "@/lib/settings/assistantSettings";
import { gatherLife } from "@/lib/ai/lifeFacts";
import { BOX_BROWSER_EVENT, BOX_OPEN_EVENT, BOX_RUN_EVENT, BOX_STATE_EVENT, BOX_STOP_EVENT, BOX_UNDO_EVENT, type BoxRun, type BoxSource, type BoxState, type BoxTarget } from "@/lib/ai/oneBox";
import { isDesktop, openExternal } from "@/lib/native/platform";
import { formatClock, pomodoro } from "@/lib/tasks/pomodoro";
import { parseQuickCommand } from "@/lib/search/quickCommand";
import { toLocalDateStr } from "@/lib/utils";
import type { CaptureItem } from "@/lib/ai/capture";
import { readTyped } from "@/modules/taskbar/when";
import { errorText } from "@/lib/values";

type Tell = (state: BoxState) => void;

const SAY_EVERY_MS = 80;
const TURN_KEEP_MS = 10 * 60_000;
function startFocus(minutes?: number): string {
  if (pomodoro.getState().running && pomodoro.getState().phase === "focus") throw new Error("Focus is already running");
  // A break in progress is skipped, back to focus.
  if (pomodoro.getState().phase === "break") pomodoro.reset();
  if (minutes) pomodoro.setDuration(minutes * 60);
  pomodoro.start();
  return formatClock(pomodoro.getState().remaining);
}

/** Runs what the box sends: files an entry, or answers a question. One runs at a time; a new one stops the last. */
export function useOneBox() {
  const capture = useCapture();
  const openTarget = useTodayActions();
  const queryClient = useQueryClient();
  const tasks = useTasks();
  const latest = useRef({ capture, tasks });
  latest.current = { capture, tasks };
  const stopper = useRef<AbortController | null>(null);
  const last = useRef<Captured | null>(null);
  const turns = useRef<{ at: number; list: Turn[]; chat: string }>({ at: 0, list: [], chat: "" });

  const log = useCallback(async (text: string, tell: Tell) => {
    const command = parseQuickCommand(text);
    if (command.kind === "invalid") throw new Error(command.reason);
    if (command.kind === "focus") {
      return tell({ phase: "saved", lines: [{ icon: "focus", label: "Focus", text: `Started, ${startFocus(command.minutes)} to go` }], ask: null, rest: "", canUndo: false, hint: null });
    }
    const typed = command.kind === "task" ? readTyped(command.name, toLocalDateStr()) : null;
    const picked: CaptureItem[] | undefined = typed ? [{ kind: "task", title: typed.name, day: typed.day, time: typed.time }] : command.kind === "note" && command.text !== text.trim() ? [{ kind: "note", text: command.text }] : undefined;
    tell({ phase: "working", text: assistantAi("capture") && !picked ? "Filing it" : "Saving" });
    const done = await latest.current.capture(text, picked);
    last.current = done;
    tell({ phase: "saved", lines: done.lines, ask: done.ask, rest: done.rest, canUndo: done.lines.some((l) => l.icon !== "failed"), hint: done.hint });
  }, []);

  const ask = useCallback(
    async (typed: string, tell: Tell, signal: AbortSignal) => {
      const question = typed.trim().replace(/^\?\s*/, "").slice(0, 2000);
      if (!question) throw new Error("Type a question first");
      const ai = assistantAi("capture");
      if (!ai) throw new Error(`${NO_ASSISTANT}, to ask questions`);
      const say: Tell = (s) => void (signal.aborted || tell(s));
      const today = toLocalDateStr();
      if (Date.now() - turns.current.at > TURN_KEEP_MS) turns.current = { at: 0, list: [], chat: `box:${crypto.randomUUID()}` };
      const { chat } = turns.current;
      const history = turns.current.list;

      say({ phase: "working", text: "Working out where to look" });
      const plan = await askAi(planInput(ai, question, today, history)).then(parseJsonReply).catch(() => null);
      const query = checkQuery(plan, question);
      if (signal.aborted) return;
      say({ phase: "working", text: `Reading your ${query.sources.join(", ")}` });
      const { facts, missing } = await gatherLife(query, today, latest.current.tasks, async (range) => (await queryClient.fetchQuery(calendarEventsQuery(range))).events);
      if (signal.aborted) return;
      const { kept, cut } = fitFacts(facts);
      const notes = [...missing, ...(cut.length ? [`only part of ${cut.join(", ")} fitted`] : [])];
      say({ phase: "working", text: `Thinking over ${kept.length} ${kept.length === 1 ? "thing" : "things"} found` });

      let answer = "";
      let told = 0;
      let short = false;
      const sources = (): BoxSource[] => cited(answer, kept.length).map((n) => ({ n, title: kept[n - 1].title, detail: kept[n - 1].detail, open: kept[n - 1].open }));
      let browser = browserDesk.get(chat);
      const off = browserDesk.subscribe(() => {
        const now = browserDesk.get(chat);
        if (now === browser) return;
        browser = now;
        say(now.ask || now.problem ? { phase: "browser", ...now } : answer ? { phase: "answer", text: answer, sources: [], done: false } : { phase: "working", text: "Thinking" });
      });
      await streamAi(
        { ...answerInput(ai, question, today, kept, notes, history), browser: chat },
        (e) => {
          if (e.type === "done") short = e.truncated;
          if (e.type !== "text") return;
          answer += e.text;
          if (Date.now() - told < SAY_EVERY_MS) return;
          told = Date.now();
          say({ phase: "answer", text: answer, sources: [], done: false });
        },
        signal,
      ).finally(off);
      if (!answer.trim()) throw new Error("The AI gave no answer. Try again, or ask it another way");
      const text = `${answer.trim()}${short ? "…" : ""}${notes.length ? `\n\nNot complete: ${notes.join("; ")}.` : ""}`;
      turns.current = { chat, at: Date.now(), list: [...history, { question, answer: answer.trim() }].slice(-4) };
      say({ phase: "answer", text, sources: sources(), done: true });
    },
    [queryClient],
  );

  const stop = useCallback(() => stopper.current?.abort(), []);

  const run = useCallback(
    async ({ mode, text }: Pick<BoxRun, "mode" | "text">, tell: Tell) => {
      stop();
      const mine = new AbortController();
      stopper.current = mine;
      try {
        await (mode === "ask" ? ask(text, tell, mine.signal) : log(text, tell));
      } catch (err) {
        if (!mine.signal.aborted) tell({ phase: "failed", message: errorText(err) });
      }
    },
    [ask, log, stop],
  );

  const undo = useCallback(async (tell: Tell) => {
    const done = last.current;
    last.current = null;
    if (!done) return tell({ phase: "failed", message: "There is nothing to undo" });
    try {
      await done.undo();
      tell({ phase: "undone" });
    } catch (err) {
      tell({ phase: "failed", message: `Not everything could be undone. ${errorText(err)}` });
    }
  }, []);

  const open = useCallback(
    async (target: BoxTarget) => {
      if (target.kind === "url") return openExternal(target.id);
      await openTarget({ type: "open", kind: target.kind, id: target.id });
    },
    [openTarget],
  );

  return { run, undo, open, stop };
}

/** Answers the desktop box window. Mount once, where the signed-in app lives. A no-op on the web. */
export function useOneBoxWindow() {
  const box = useOneBox();
  const latest = useRef(box);
  latest.current = box;

  useEffect(() => {
    if (!isDesktop()) return;
    let gone = false;
    const stops: (() => void)[] = [];
    void import("@tauri-apps/api/event").then(async ({ listen, emitTo }) => {
      const teller = (id: number): Tell => (state) => void emitTo("command", BOX_STATE_EVENT, { id, state });
      const all = await Promise.all([
        listen<BoxRun>(BOX_RUN_EVENT, ({ payload }) => void latest.current.run(payload, teller(payload.id))),
        listen<{ id: number }>(BOX_UNDO_EVENT, ({ payload }) => void latest.current.undo(teller(payload.id))),
        listen<{ id: string; allow: boolean }>(BOX_BROWSER_EVENT, ({ payload }) => browserDesk.answer(payload.id, payload.allow === true)),
        listen(BOX_STOP_EVENT, () => latest.current.stop()),
        listen<BoxTarget>(BOX_OPEN_EVENT, ({ payload }) => void latest.current.open(payload).catch((err) => console.error("[luna] could not open a source:", errorText(err)))),
      ]);
      if (gone) all.forEach((off) => off());
      else stops.push(...all);
    });
    return () => {
      gone = true;
      stops.forEach((off) => off());
    };
  }, []);
}
