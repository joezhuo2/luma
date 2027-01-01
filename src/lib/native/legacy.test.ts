import { beforeEach, describe, expect, it } from "vitest";
import { mergeToday, parseToday } from "../obsidian/dailyNote";
import { hasDaySection, mergeDay } from "../orbit/dayDraft";
import { OLD_SLUGS, renameKeys } from "./legacy";

describe.each(OLD_SLUGS)("settings saved by %s", (old) => {
  beforeEach(() => localStorage.clear());

  it("move to the new prefix and keep newer values", () => {
    localStorage.setItem(`${old}-theme`, "dark");
    localStorage.setItem(`${old}:mail-connected`, "1");
    localStorage.setItem(`${old}-modules`, "old");
    localStorage.setItem("luna-modules", "new");
    localStorage.setItem("lumahealth", "x");
    renameKeys(localStorage);
    expect({ ...localStorage }).toEqual({ "luna-theme": "dark", "luna:mail-connected": "1", "luna-modules": "new", lumahealth: "x" });
  });
});

describe.each(OLD_SLUGS)("daily note blocks written by %s", (old) => {
  const note = `# Day\n\n<!-- ${old}:today -->\n**Focus:** Old focus\n<!-- /${old}:today -->\n\n<!-- ${old}:day -->\nOld draft\n<!-- /${old}:day -->\n`;

  it("are read and replaced, not duplicated", () => {
    expect(parseToday(note).focus).toBe("Old focus");
    expect(hasDaySection(note)).toBe(true);
    const out = mergeDay(mergeToday(note, { focus: "New", mood: null, reflection: "" }), "New draft");
    expect(out).not.toContain(old);
    expect(out).not.toContain("Old draft");
    expect(out.match(/luna:(today|day)/g)).toHaveLength(4);
    expect(parseToday(out).focus).toBe("New");
    expect(mergeDay(note, "New draft")).not.toContain(old);
  });
});
