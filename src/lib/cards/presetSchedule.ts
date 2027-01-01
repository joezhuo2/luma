import { cardLayouts } from "@/lib/cards/cardLayout";
import { shortcutBlocked } from "@/lib/settings/keymap";
import { presets, type PresetSchedule, type PresetState } from "@/lib/cards/presets";

const SETTLE_MS = 300;
const WEEK = 8;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function span({ days, from, to }: PresetSchedule, now: number, offset: number): { start: number; end: number } | null {
  const today = new Date(now);
  const at = (day: number, time: string) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + day, 0, minutes(time));
  if (!days.includes(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12).getDay())) return null;
  const overnight = to <= from;
  const start = at(offset, from).getTime();
  const end = at(offset + (overnight ? 1 : 0), to).getTime();
  return { start, end: end > start ? end : start + (minutes(to) - minutes(from) + (overnight ? 1440 : 0)) * 60_000 };
}

export function due({ presets: list, handled }: PresetState, now: number): { id: string; start: number } | null {
  let best: { id: string; start: number } | null = null;
  for (const { id, schedule } of list) {
    if (!schedule?.on) continue;
    for (const offset of [-1, 0]) {
      const hit = span(schedule, now, offset);
      if (!hit || hit.start > now || hit.end <= now || hit.start <= handled || hit.start < schedule.since) continue;
      if (!best || hit.start > best.start) best = { id, start: hit.start };
    }
  }
  return best;
}

export function nextStart({ presets: list }: PresetState, now: number): number | null {
  const starts = list.flatMap(({ schedule }) =>
    schedule?.on ? Array.from({ length: WEEK }, (_, offset) => span(schedule, now, offset)?.start ?? 0).filter((start) => start > now) : [],
  );
  return starts.length ? Math.min(...starts) : null;
}

export const cardDragging = () => document.body.matches(".home-dragging, .card-resizing");

export function startPresetSchedule(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  let dragging = false;
  let stopWaiting: (() => void) | null = null;

  const busy = () =>
    held || dragging || cardDragging() || cardLayouts.editing() !== null || shortcutBlocked({ target: document.activeElement, defaultPrevented: false, isComposing: false });

  const soon = () => {
    settle ??= setTimeout(check, SETTLE_MS);
  };

  const wait = () => {
    if (stopWaiting) return;
    const seen = new MutationObserver(soon);
    seen.observe(document.body, { childList: true, subtree: true });
    const stopLayouts = cardLayouts.subscribe(soon);
    const events = ["focusout", "pointerup", "pointercancel", "dragend"];
    events.forEach((name) => document.addEventListener(name, soon, true));
    stopWaiting = () => {
      seen.disconnect();
      stopLayouts();
      events.forEach((name) => document.removeEventListener(name, soon, true));
      stopWaiting = null;
    };
  };

  function check() {
    clearTimeout(timer);
    clearTimeout(settle);
    settle = undefined;
    if (presets.sync()) return;
    const now = Date.now();
    const state = presets.getState();
    if (state.handled > now || state.presets.some((p) => p.schedule && p.schedule.since > now)) return presets.rewind(now);
    const hit = due(state, now);
    if (hit && !busy()) return presets.switchTo(hit.id, hit.start);
    if (hit) wait();
    else stopWaiting?.();
    const next = nextStart(state, now);
    if (next !== null) timer = setTimeout(check, next - now);
  }

  const press = () => {
    held = true;
  };
  const release = () => {
    held = false;
  };
  const drag = () => {
    dragging = true;
  };
  const drop = () => {
    held = false;
    dragging = false;
  };
  const back = () => {
    if (document.visibilityState === "visible") check();
  };
  const away = () => {
    held = false;
  };

  const page: [string, () => void][] = [["pointerdown", press], ["pointerup", release], ["pointercancel", release], ["dragstart", drag], ["dragend", drop], ["drop", drop], ["visibilitychange", back]];
  const win: [string, () => void][] = [["focus", back], ["online", back], ["storage", check], ["blur", away]];
  page.forEach(([name, run]) => document.addEventListener(name, run, true));
  win.forEach(([name, run]) => window.addEventListener(name, run));
  const stop = presets.subscribe(check);
  check();

  return () => {
    stop();
    stopWaiting?.();
    clearTimeout(timer);
    clearTimeout(settle);
    page.forEach(([name, run]) => document.removeEventListener(name, run, true));
    win.forEach(([name, run]) => window.removeEventListener(name, run));
  };
}
