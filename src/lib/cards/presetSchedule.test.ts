import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { cardLayouts } from "./cardLayout";
import { presets, type Preset, type PresetSchedule } from "./presets";
import { due, nextStart, startPresetSchedule } from "./presetSchedule";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const ALL = [0, 1, 2, 3, 4, 5, 6];
const time = (text: string) => new Date(text).getTime();
const preset = (id: string, schedule: Partial<PresetSchedule>): Preset => ({ id, name: id, layouts: {}, pins: [], schedule: { on: true, days: ALL, from: "09:00", to: "17:00", since: 0, ...schedule } });
const state = (list: Preset[], handled = 0) => ({ presets: list, active: null, handled });

let stop: (() => void) | undefined;
const zone = process.env.TZ;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(time("2026-12-30T08:00:00"));
  localStorage.clear();
  document.body.innerHTML = "";
  cardLayouts._reset();
  presets._reset();
  vi.clearAllMocks();
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe("which preset is due", () => {
  it("runs across midnight on the day it began", () => {
    const night = preset("night", { days: [3], from: "22:00", to: "02:00" });
    expect(due(state([night]), time("2026-12-31T01:00:00"))).toEqual({ id: "night", start: time("2026-12-30T22:00:00") });
    expect(due(state([night]), time("2026-12-31T02:00:00"))).toBeNull();
    expect(due(state([night]), time("2026-12-30T01:00:00"))).toBeNull();
  });

  it("picks the one that began last when two overlap, and does not fall back when it ends", () => {
    const both = [preset("trading", { from: "09:30", to: "11:00" }), preset("school", {})];
    expect(due(state(both), time("2026-12-30T10:00:00"))?.id).toBe("trading");
    expect(due(state(both, time("2026-12-30T09:30:00")), time("2026-12-30T12:00:00"))).toBeNull();
  });

  it("finds the next start up to a week ahead", () => {
    expect(nextStart(state([preset("a", { days: [3] })]), time("2026-12-30T10:00:00"))).toBe(time("2027-01-06T09:00:00"));
    expect(nextStart(state([preset("a", { days: [] }), preset("b", { on: false })]), Date.now())).toBeNull();
  });

  it("starts once when the clocks change", () => {
    process.env.TZ = "America/Toronto";
    const spring = preset("a", { from: "02:30", to: "02:45" });
    const before = time("2027-03-14T01:00:00");
    const start = nextStart(state([spring]), before)!;
    expect(start - before).toBe(90 * 60_000);
    expect(due(state([spring]), start)?.start).toBe(start);
    const autumn = preset("b", { from: "01:30", to: "04:00" });
    const first = nextStart(state([autumn]), time("2026-11-01T00:00:00"))!;
    expect(due(state([autumn], first), first + 60 * 60_000)).toBeNull();
    expect(nextStart(state([autumn]), first)! - first).toBe(25 * 3_600_000);
  });
});

function saved(name: string, x: number, schedule?: Partial<PresetSchedule>) {
  cardLayouts.set("home", { cards: { clock: { x, y: 0, w: 1, h: 1 } }, hidden: [], settings: {} });
  presets.saveAs(name);
  const { id } = presets.getState().presets.at(-1)!;
  if (schedule) presets.setSchedule(id, { on: true, days: ALL, ...schedule });
  return id;
}
const active = () => presets.getState().active;
const goTo = (text: string) => {
  vi.setSystemTime(time(text));
  window.dispatchEvent(new Event("focus"));
};

describe("switching by time", () => {
  it("switches once, with one timer, and a preset picked by hand stays until the next time", () => {
    const school = saved("School", 0, { from: "09:00", to: "17:00" });
    const evening = saved("Evening", 1, { from: "16:00", to: "20:00" });
    const other = saved("Other", 2);
    stop = startPresetSchedule();
    vi.advanceTimersByTime(1);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(3_600_000);
    expect(active()).toBe(school);
    expect(vi.getTimerCount()).toBe(1);
    presets.switchTo(other);
    vi.advanceTimersByTime(3 * 3_600_000);
    window.dispatchEvent(new Event("focus"));
    expect(active()).toBe(other);
    vi.advanceTimersByTime(4 * 3_600_000);
    expect(active()).toBe(evening);
  });

  it("follows a switch made in another window", () => {
    saved("School", 0);
    const other = saved("Other", 1);
    stop = startPresetSchedule();
    const state = JSON.parse(localStorage.getItem("luna-presets")!);
    localStorage.setItem("luna-presets", JSON.stringify({ ...state, active: null, presets: state.presets.slice(1) }));
    window.dispatchEvent(new StorageEvent("storage", { key: "luna-presets" }));
    expect(presets.getState().presets.map((p) => p.id)).toEqual([other]);
    expect(active()).toBeNull();
  });

  it("sets no timer without a schedule", () => {
    saved("Plain", 0);
    stop = startPresetSchedule();
    vi.advanceTimersByTime(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not switch at once when its hours are set inside them", () => {
    saved("Early", 0, { from: "07:00", to: "17:00" });
    const other = saved("Other", 1);
    stop = startPresetSchedule();
    goTo("2026-12-30T08:30:00");
    expect(active()).toBe(other);
  });

  it("catches up after sleep, but not for a time that is over", () => {
    const school = saved("School", 0, { from: "09:00", to: "11:00" });
    const other = saved("Other", 1);
    stop = startPresetSchedule();
    goTo("2026-12-30T12:00:00");
    expect(active()).toBe(other);
    goTo("2026-12-31T10:00:00");
    expect(active()).toBe(school);
  });

  it("works again after the clock was set back from a wrong date", () => {
    const school = saved("School", 0, { from: "09:00", to: "11:00" });
    const other = saved("Other", 1);
    stop = startPresetSchedule();
    goTo("2027-06-01T12:00:00");
    presets.switchTo(school);
    presets.switchTo(other);
    goTo("2026-12-30T08:00:00");
    expect(active()).toBe(other);
    vi.advanceTimersByTime(3_600_000);
    expect(active()).toBe(school);
  });

  it("follows a new time zone", () => {
    process.env.TZ = "America/Toronto";
    vi.setSystemTime(Date.UTC(2026, 11, 30, 11));
    const school = saved("School", 0, { from: "09:00", to: "11:00" });
    saved("Other", 1);
    stop = startPresetSchedule();
    vi.setSystemTime(Date.UTC(2026, 11, 30, 12));
    process.env.TZ = "America/St_Johns";
    window.dispatchEvent(new Event("focus"));
    expect(active()).not.toBe(school);
    vi.advanceTimersByTime(30 * 60_000);
    expect(active()).toBe(school);
  });

  it("keeps an unsaved layout one Undo away for as long as it takes", () => {
    saved("School", 0, { from: "09:00", to: "17:00" });
    saved("Other", 1);
    cardLayouts.set("home", { cards: { clock: { x: 2, y: 0, w: 1, h: 1 } }, hidden: [], settings: {} });
    stop = startPresetSchedule();
    vi.advanceTimersByTime(3_600_000);
    const [, options] = vi.mocked(toast).mock.calls.at(-1) as unknown as [string, { duration: number; action: { onClick: () => void } }];
    expect(options.duration).toBe(Infinity);
    options.action.onClick();
    expect(cardLayouts.get("home").cards.clock.x).toBe(2);
  });

  it("leaves changes alone when the preset is already active", () => {
    const school = saved("School", 0, { from: "09:00", to: "17:00" });
    cardLayouts.set("home", { cards: { clock: { x: 2, y: 0, w: 1, h: 1 } }, hidden: [], settings: {} });
    stop = startPresetSchedule();
    vi.advanceTimersByTime(3_600_000);
    expect(active()).toBe(school);
    expect(cardLayouts.get("home").cards.clock.x).toBe(2);
  });
});

describe("while the user is busy", () => {
  const settle = () => vi.advanceTimersByTimeAsync(400);

  it.each<[string, () => void, () => void]>([
    ["editing a layout", () => cardLayouts.setEditing("home"), () => cardLayouts.setEditing(null)],
    [
      "typing",
      () => {
        document.body.innerHTML = "<input>";
        document.querySelector("input")!.focus();
      },
      () => document.querySelector("input")!.blur(),
    ],
    ["in a dialog", () => document.body.insertAdjacentHTML("beforeend", '<div role="dialog"></div>'), () => document.querySelector("[role=dialog]")!.remove()],
    [
      "dragging a card",
      () => {
        document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      },
      () => {
        document.body.dispatchEvent(new Event("pointerup", { bubbles: true }));
      },
    ],
    [
      "dragging a file or a task",
      () => {
        document.body.dispatchEvent(new Event("dragstart", { bubbles: true }));
        document.body.dispatchEvent(new Event("pointercancel", { bubbles: true }));
      },
      () => {
        document.body.dispatchEvent(new Event("dragend", { bubbles: true }));
      },
    ],
  ])("waits: %s", async (_name, start, end) => {
    const school = saved("School", 0, { from: "09:00", to: "17:00" });
    const other = saved("Other", 1);
    stop = startPresetSchedule();
    start();
    await vi.advanceTimersByTimeAsync(3_700_000);
    expect(active()).toBe(other);
    end();
    await settle();
    expect(active()).toBe(school);
  });

  it("drops the switch when its time ends first", async () => {
    saved("School", 0, { from: "09:00", to: "10:00" });
    const other = saved("Other", 1);
    stop = startPresetSchedule();
    cardLayouts.setEditing("home");
    await vi.advanceTimersByTimeAsync(3 * 3_600_000);
    cardLayouts.setEditing(null);
    await settle();
    expect(active()).toBe(other);
  });
});
