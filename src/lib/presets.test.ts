import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { cardLayouts } from "./cardLayout";
import { cardPins } from "./cardPins";
import { bindingFor, KEYMAP, presetKeyId, setBinding } from "./keymap";
import { findConflict } from "./keymapConflicts";
import { look } from "./look";
import { MAX_PRESETS, presets, PRESETS_KEY, readPresets } from "./presets";
import { applyImport, exportSettings, planImport } from "./settingsFile";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const said = vi.mocked(toast);
type Shown = { description?: string; duration?: number; id?: string; action: { onClick: () => void } };
const lastToast = () => said.mock.calls.at(-1) as unknown as [string, Shown];
const undo = () => lastToast()[1].action.onClick();

const at = (x: number) => ({ cards: { clock: { x, y: 0, w: 1, h: 1 } }, hidden: [], settings: {} });
const pin = { page: "orbit" as const, id: "habits", label: "Habits", size: { w: 1, h: 1 } };
const list = () => presets.getState().presets;
const named = (name: string) => list().find((p) => p.name === name)!;
const x = () => cardLayouts.get("home").cards.clock?.x;

function reload() {
  cardLayouts._reset();
  cardPins._reset();
  look._reset();
  presets._reset();
}

beforeEach(() => {
  localStorage.clear();
  reload();
  vi.clearAllMocks();
});

function two() {
  cardLayouts.set("home", at(0));
  presets.saveAs("School");
  cardLayouts.set("home", { ...at(2), hidden: ["mail"], settings: { clock: { rows: 4 } } });
  cardLayouts.set("trades", { cards: {}, hidden: ["stats"], settings: {} });
  cardPins.add(pin);
  presets.saveAs("Trading");
}

describe("save and switch", () => {
  it("brings back layouts, card settings, hidden cards and pins of every page", () => {
    two();
    presets.switchTo(named("School").id);
    expect(x()).toBe(0);
    expect(cardLayouts.get("home").hidden).toEqual([]);
    expect(cardLayouts.get("trades").hidden).toEqual([]);
    expect(cardPins.getState()).toEqual([]);
    presets.switchTo(named("Trading").id);
    reload();
    expect(cardLayouts.get("home")).toEqual({ ...at(2), hidden: ["mail"], settings: { clock: { rows: 4 } } });
    expect(cardLayouts.get("trades").hidden).toEqual(["stats"]);
    expect(cardPins.getState()).toEqual([pin]);
    expect(presets.getState().active).toBe(named("Trading").id);
  });

  it("leaves the look alone unless it is ticked", () => {
    look.set(null, { radius: 4 });
    presets.saveAs("Plain");
    presets.saveAs("Sharp", true);
    look.set(null, { radius: 18 });
    presets.switchTo(named("Plain").id);
    expect(look.getState().app.radius).toBe(18);
    presets.switchTo(named("Sharp").id);
    expect(look.getState().app.radius).toBe(4);
    expect(lastToast()[1].description).toMatch(/not saved/);
    undo();
    expect(look.getState().app.radius).toBe(18);
  });

  it("goes round with next", () => {
    two();
    presets.next();
    expect(presets.getState().active).toBe(named("School").id);
    presets.next();
    expect(presets.getState().active).toBe(named("Trading").id);
  });
});

describe("unsaved changes", () => {
  it("notices them, whatever order the data is in", () => {
    two();
    expect(presets.changed()).toBe(false);
    cardLayouts.set("home", { settings: { clock: { rows: 4 } }, hidden: ["mail"], cards: { clock: { h: 1, w: 1, y: 0, x: 2 } } });
    cardLayouts.set("mail", { cards: {}, hidden: [], settings: { list: {} } });
    expect(presets.changed()).toBe(false);
    cardLayouts.set("home", at(1));
    expect(presets.changed()).toBe(true);
  });

  it("never touches the preset by itself, and Undo brings the layout back", () => {
    two();
    cardLayouts.set("home", at(1));
    const saved = named("Trading");
    presets.switchTo(named("School").id);
    expect(named("Trading")).toEqual(saved);
    expect(lastToast()[1]).toMatchObject({ description: expect.stringMatching(/not saved/), duration: 20_000 });
    expect(lastToast()[1].id).toBeUndefined();
    undo();
    expect(x()).toBe(1);
    expect(presets.getState().active).toBe(saved.id);
    expect(presets.changed()).toBe(true);
  });

  it("undoing after more changes keeps those too", () => {
    two();
    presets.switchTo(named("School").id);
    const first = lastToast()[1].action.onClick;
    cardLayouts.set("home", at(1));
    first();
    expect(x()).toBe(2);
    undo();
    expect(x()).toBe(1);
  });

  it("goes back to the saved one, or updates it, both with Undo", () => {
    two();
    const { id } = named("Trading");
    cardLayouts.set("home", at(1));
    presets.switchTo(id);
    expect(x()).toBe(2);
    undo();
    expect(x()).toBe(1);
    presets.update(id);
    expect(presets.changed()).toBe(false);
    undo();
    expect(presets.changed()).toBe(true);
    expect(x()).toBe(1);
  });
});

describe("managing", () => {
  it("renames, reorders and duplicates, with names that never clash", () => {
    two();
    presets.rename(named("School").id, "trading");
    presets.rename(named("trading 2").id, "   ");
    presets.duplicate(named("Trading").id);
    expect(list().map((p) => p.name)).toEqual(["trading 2", "Trading", "Trading 3"]);
    presets.move(named("Trading 3").id, -1);
    presets.move(named("trading 2").id, -1);
    expect(list().map((p) => p.name)).toEqual(["trading 2", "Trading 3", "Trading"]);
  });

  it("undoes a delete with its place, key and active mark", () => {
    two();
    const { id } = named("School");
    presets.switchTo(id);
    setBinding(presetKeyId(id), "Alt+Digit1");
    presets.remove(id);
    expect(presets.getState().active).toBeNull();
    expect(bindingFor(presetKeyId(id))).toBeUndefined();
    undo();
    expect(list()[0].id).toBe(id);
    expect(presets.getState().active).toBe(id);
    expect(bindingFor(presetKeyId(id))).toBe("Alt+Digit1");
  });

  it("stops at 20", () => {
    for (let i = 0; i < MAX_PRESETS; i++) expect(presets.saveAs("Week")).toBe(true);
    expect(presets.saveAs("Week")).toBe(false);
    presets.duplicate(list()[0].id);
    expect(new Set(list().map((p) => p.name)).size).toBe(MAX_PRESETS);
  });

  it("checks preset keys for clashes with every page", () => {
    two();
    const action = KEYMAP.find((a) => a.id === presetKeyId(named("School").id))!;
    expect(findConflict(KEYMAP, action, "KeyJ", bindingFor)?.id).toBe("general.nextPage");
    setBinding(action.id, "Alt+Digit1");
    const page = KEYMAP.find((a) => a.category === "horizon" && !a.scope)!;
    expect(findConflict(KEYMAP, page, "Alt+Digit1", bindingFor)?.id).toBe(action.id);
  });
});

describe("broken data", () => {
  it.each(["{", "null", "[]", '{"presets":5}', '{"presets":[null,1,{"id":"a"},{"id":"../a","name":"A","layouts":{}}]}'])("%s gives no presets", (text) => {
    expect(readPresets(text, 7)).toEqual({ presets: [], active: null, handled: 7 });
  });

  it("keeps the good parts", () => {
    const text = JSON.stringify({
      active: "gone",
      handled: "x",
      presets: [
        { id: "a", name: " A ", layouts: { home: { cards: { clock: { x: 9 } }, hidden: "x" }, "../x": {} }, pins: [{ page: "nowhere" }], schedule: { from: "25:00", to: "9" }, look: { app: { radius: 900 } } },
        { id: "a", name: "Twin", layouts: {} },
      ],
    });
    const { presets: found, active } = readPresets(text, 7);
    expect(active).toBeNull();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "A", layouts: { home: { cards: {}, hidden: [], settings: {} } }, pins: [], look: { app: { radius: 20 } } });
    expect(found[0].schedule).toBeUndefined();
  });

  it("says so when the storage is full, and keeps working", () => {
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    presets.saveAs("School");
    full.mockRestore();
    expect(said.error).toHaveBeenCalledWith(expect.stringMatching(/could not save/), expect.anything());
    expect(list()).toHaveLength(1);
  });
});

it("travels with export and import", () => {
  two();
  presets.setSchedule(named("School").id, { on: true, days: [6], from: "10:00", to: "12:00" });
  setBinding(presetKeyId(named("School").id), "Alt+Digit1");
  const file = exportSettings();
  const saved = localStorage.getItem(PRESETS_KEY);
  const before = list();
  localStorage.clear();
  reload();
  expect(list()).toEqual([]);
  applyImport(planImport(file));
  reload();
  expect(localStorage.getItem(PRESETS_KEY)).toBe(saved);
  expect(list()).toEqual(before);
  expect(JSON.parse(localStorage.getItem("luna-keymap")!)).toMatchObject({ [presetKeyId(before[0].id)]: "Alt+Digit1" });
});
