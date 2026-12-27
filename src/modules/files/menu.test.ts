import { describe, expect, it } from "vitest";
import { firstMenu, letterProblem, menuName, moveItem, readMenu, savedMenu } from "./menu";

const letterOf = (list: ReturnType<typeof readMenu>, id: string) => list.find((i) => i.id === id)?.letter;

describe("the right-click menu", () => {
  it("starts as the program does, and survives damage", () => {
    for (const raw of [undefined, null, 5, [], { order: 3, off: {}, letters: [] }, { order: ["x"] }]) expect(readMenu(raw)).toEqual(firstMenu());
    expect(readMenu(savedMenu(firstMenu()))).toEqual(firstMenu());
  });

  it("keeps the saved order, puts new actions beside their neighbours and drops a doubled letter", () => {
    const list = readMenu({ order: ["delete", "copy", "delete", "nonsense"], off: ["copy"], letters: { delete: "q", copy: "Q", open: "oo" } });
    const ids = list.map((i) => i.id);
    expect(ids.indexOf("delete")).toBeLessThan(ids.indexOf("copy"));
    expect(new Set(ids).size).toBe(firstMenu().length);
    expect(ids[ids.indexOf("copy") + 1]).toBe("paste");
    expect(list.find((i) => i.id === "copy")).toEqual({ id: "copy", on: false, letter: "" });
    expect([letterOf(list, "delete"), letterOf(list, "rename")]).toEqual(["Q", "R"]);
  });

  it("moves one step and stays inside the list", () => {
    const ids = (by: number, id: string) => moveItem(firstMenu(), id, by).map((i) => i.id);
    expect(ids(1, "open").slice(0, 2)).toEqual([firstMenu()[1].id, "open"]);
    expect(ids(-1, "open")).toEqual(firstMenu().map((i) => i.id));
  });

  it("takes one letter that nothing else uses", () => {
    expect(letterProblem(firstMenu(), "open", "R")).toBe(`R is the key of ${menuName("rename")}`);
    expect(letterProblem(firstMenu(), "rename", "R")).toBeNull();
    expect(letterProblem(firstMenu(), "open", "3")).toBe("Use one letter from A to Z");
    expect(letterProblem(firstMenu(), "open", "")).toBeNull();
  });
});
