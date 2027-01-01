import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { arrange, cardLayouts, moveCard } from "./cardLayout";
import { cardPins } from "./cardPins";
import { bindingFor, KEYMAP, presetKeyId, setBinding } from "../settings/keymap";
import { findConflict } from "../settings/keymapConflicts";
import { look } from "../settings/look";
import { perfSettings } from "../settings/perfSettings";
import { cardLists } from "./presetCompare";
import { MAX_PRESETS, presets, PRESETS_KEY, readPresets, UNSAVED_KEY } from "./presets";
import { applyImport, exportSettings, planImport } from "../settings/settingsFile";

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
  cardLists._reset();
  perfSettings._reset();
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
    expect(lastToast()[1].id).toMatch(/^unsaved-/);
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

const cards = ["clock", "mail", "vault"].map((id) => ({ id, label: id, defaultSize: { w: 1, h: 1 }, settings: [{ key: "rows", label: "Rows", type: "number" as const, min: 1, max: 9, default: 4 }], render: () => null }));

describe("what counts as a change", () => {
  beforeEach(() => {
    cardLists.know("home", cards);
    presets.saveAs("Default");
  });

  it("a card moved away and back, hidden and shown, or set back to its default does not", () => {
    const start = arrange(cardLayouts.get("home"), cards);
    cardLayouts.place("home", moveCard(start, "clock", 0, 3));
    expect(presets.changed()).toBe(true);
    cardLayouts.place("home", start);
    expect(presets.changed()).toBe(false);
    cardLayouts.hide("home", "mail", start);
    expect(presets.changed()).toBe(true);
    cardLayouts.show("home", "mail", arrange(cardLayouts.get("home"), cards));
    expect(presets.changed()).toBe(false);
    cardLayouts.setValues("home", "clock", { rows: 5 });
    expect(presets.changed()).toBe(true);
    cardLayouts.setValues("home", "clock", { rows: 4 });
    expect(presets.changed()).toBe(false);
  });

  it("a resized card does", () => {
    const start = arrange(cardLayouts.get("home"), cards);
    cardLayouts.place("home", { ...start, vault: { ...start.vault, h: 2 } });
    expect(presets.changed()).toBe(true);
  });
});

describe("nothing gets lost", () => {
  it("offers Undo of a delete again until there is room", () => {
    for (let i = 0; i < MAX_PRESETS; i++) presets.saveAs(`P${i}`);
    presets.remove(named("P0").id);
    presets.saveAs("New");
    undo();
    expect(list()).toHaveLength(MAX_PRESETS);
    expect(lastToast()[1]).toMatchObject({ duration: Infinity, description: expect.stringMatching(/Delete another/) });
    const again = lastToast()[1].action.onClick;
    presets.remove(named("New").id);
    again();
    expect(list()[0].name).toBe("P0");
  });

  it("does not give one key to two presets when a delete is undone", () => {
    two();
    const [a, b] = list();
    setBinding(presetKeyId(a.id), "Alt+Digit3");
    presets.remove(a.id);
    const back = lastToast()[1].action.onClick;
    setBinding(presetKeyId(b.id), "Alt+Digit3");
    back();
    expect(bindingFor(presetKeyId(a.id))).toBe("");
    expect(bindingFor(presetKeyId(b.id))).toBe("Alt+Digit3");
  });

  it("takes over what another window saved, layouts too", () => {
    two();
    const other = JSON.parse(localStorage.getItem(PRESETS_KEY)!);
    other.presets.push({ ...other.presets[0], id: "other", name: "Other" });
    other.active = "other";
    localStorage.setItem(PRESETS_KEY, JSON.stringify(other));
    localStorage.setItem("luna-cards-home", JSON.stringify(at(0)));
    expect(presets.sync()).toBe(true);
    expect(presets.sync()).toBe(false);
    expect(x()).toBe(0);
    presets.switchTo(named("Trading").id);
    expect(list().map((p) => p.name)).toEqual(["School", "Trading", "Other"]);
  });

  it("keeps a preset's look while it is switched off", () => {
    look.set(null, { radius: 4 });
    presets.saveAs("Sharp", true);
    const { id } = list()[0];
    presets.setLook(id, false);
    look.set(null, { radius: 18 });
    reload();
    expect(list()[0].look).toBeUndefined();
    presets.setLook(id, true);
    expect(list()[0].look?.app.radius).toBe(4);
  });

  it("takes the current look after an update made while the look was off, and Undo brings the old one back", () => {
    look.set(null, { radius: 4 });
    presets.saveAs("Sharp", true);
    const { id } = list()[0];
    presets.setLook(id, false);
    look.set(null, { radius: 18 });
    presets.update(id);
    presets.setLook(id, true);
    expect(list()[0].look?.app.radius).toBe(18);
    undo();
    expect(list()[0].look?.app.radius).toBe(4);
    presets.setLook(id, false);
    presets.update(id);
    undo();
    presets.setLook(id, true);
    expect(list()[0].look?.app.radius).toBe(4);
  });

  it("carries animations switched off with the look", () => {
    perfSettings.setSwitch("reduceTransitions", true);
    presets.saveAs("Still", true);
    perfSettings.setSwitch("reduceTransitions", false);
    expect(presets.changed()).toBe(true);
    presets.switchTo(list()[0].id);
    expect(perfSettings.getState().reduceTransitions).toBe(true);
    undo();
    expect(perfSettings.getState().reduceTransitions).toBe(false);
  });

  it("offers an unsaved layout again after a restart, until it is taken or closed", () => {
    two();
    cardLayouts.set("home", at(1));
    presets.switchTo(named("School").id, Date.now() + 1);
    reload();
    said.mockClear();
    presets.offerUnsaved();
    expect(said).toHaveBeenCalledTimes(1);
    undo();
    expect(x()).toBe(1);
    expect(localStorage.getItem(UNSAVED_KEY)).toBeNull();
    presets.switchTo(named("School").id, Date.now() + 2);
    (lastToast()[1] as unknown as { onDismiss: () => void }).onDismiss();
    expect(localStorage.getItem(UNSAVED_KEY)).toBeNull();
  });

  it("shows a new message when an Undo does not fit in the storage, and when it works", () => {
    two();
    cardLayouts.set("home", at(1));
    presets.switchTo(named("School").id);
    const first = lastToast()[1].id;
    const set = Storage.prototype.setItem;
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === "luna-cards-home" && value === JSON.stringify(cardLayouts.get("home")) && x() === 1) throw new Error("full");
      set.call(this, key, value);
    });
    undo();
    full.mockRestore();
    expect(said.error).toHaveBeenCalledWith(expect.stringMatching(/could not switch/), expect.anything());
    expect(x()).toBe(0);
    const second = lastToast()[1].id;
    expect(second).not.toBe(first);
    expect(localStorage.getItem(UNSAVED_KEY)).not.toBeNull();
    undo();
    expect(x()).toBe(1);
    expect(localStorage.getItem(UNSAVED_KEY)).toBeNull();
    const third = lastToast()[1].id;
    undo();
    expect(x()).toBe(0);
    expect(lastToast()[1].id).not.toBe(third);
  });

  it("changes nothing when the layouts do not fit in the storage", () => {
    two();
    const before = { ...localStorage };
    const set = Storage.prototype.setItem;
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === "luna-cards-trades" && !value.includes("stats")) throw new Error("full");
      set.call(this, key, value);
    });
    presets.switchTo(named("School").id);
    full.mockRestore();
    expect(said.error).toHaveBeenCalledWith(expect.stringMatching(/could not switch/), expect.anything());
    expect(x()).toBe(2);
    expect(presets.getState().active).toBe(named("Trading").id);
    expect({ ...localStorage, [PRESETS_KEY]: "" }).toEqual({ ...before, [PRESETS_KEY]: "" });
  });

  it("copes with a page named like an object's own method", () => {
    two();
    localStorage.setItem("luna-cards-constructor", JSON.stringify(at(1)));
    cardLayouts._reset();
    expect(presets.changed()).toBe(true);
    presets.switchTo(named("School").id);
    expect(cardLayouts.get("constructor").hidden).toEqual([]);
    expect(presets.changed()).toBe(false);
  });
});
