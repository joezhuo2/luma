import { describe, expect, it } from "vitest";
import { moodWord, toMood, dailyNotePath, mergeToday, parseToday, pickDailyFolder, rebaseEntry, type TodayEntry } from "./dailyNote";

const entry: TodayEntry = { focus: "Ship the Orbit", mood: 8, reflection: "" };

describe("pickDailyFolder", () => {
  it("uses the folder of the newest existing daily note", () => {
    expect(pickDailyFolder(["Notes/a.md", "Journal/2026-09-01.md", "Old/2025-01-01.md", "Journal/2026-10-02.md"])).toBe("Journal");
  });

  it("keeps daily notes at the vault root when that is where they are", () => {
    expect(pickDailyFolder(["2026-10-01.md", "Ideas.md"])).toBe("");
  });

  it("falls back to Daily when the vault has no daily notes", () => {
    expect(pickDailyFolder(["Ideas.md", "Reviews/Weekly/2026-W39.md"])).toBe("Daily");
  });
});

describe("dailyNotePath", () => {
  it("joins the folder and the day", () => {
    expect(dailyNotePath("Daily", "2026-10-03")).toBe("Daily/2026-10-03.md");
    expect(dailyNotePath("", "2026-10-03")).toBe("2026-10-03.md");
  });
});

describe("mergeToday", () => {
  it("creates a tagged note when there is none", () => {
    const out = mergeToday(null, entry);
    expect(out).toMatch(/^---\ntags: \[daily\]\n---\n/);
    expect(out).toContain("**Focus:** Ship the Orbit");
    expect(out).toContain("**Mood:** 8/10");
    expect(out).not.toContain("Reflection");
  });

  it("appends the block and the tag to an existing note, leaving the rest alone", () => {
    const raw = "---\ntags: [journal]\naliases: [x]\n---\n# Saturday\n\nWent for a walk.\n";
    const out = mergeToday(raw, { ...entry, reflection: "Good day" });
    expect(out).toContain("tags: [journal, daily]");
    expect(out).toContain("aliases: [x]");
    expect(out).toContain("# Saturday\n\nWent for a walk.\n");
    expect(out.indexOf("Went for a walk")).toBeLessThan(out.indexOf("<!-- luna:today -->"));
    expect(out).toContain("**Reflection:** Good day");
  });

  it("replaces only its own block on a second save", () => {
    const first = mergeToday("# Notes\n\nBefore.\n", entry);
    const edited = first + "\nAdded in Obsidian.\n";
    const second = mergeToday(edited, { focus: "Rest", mood: 10, reflection: "" });
    expect(second.match(/<!-- luna:today -->/g)).toHaveLength(1);
    expect(second).toContain("**Focus:** Rest");
    expect(second).not.toContain("Ship the Orbit");
    expect(second).toContain("Before.");
    expect(second).toContain("Added in Obsidian.");
    expect(second.match(/daily/g)).toHaveLength(1);
  });

  it("keeps each field on one line", () => {
    const out = mergeToday(null, { focus: "a\nb", mood: null, reflection: "c\r\nd" });
    expect(out).toContain("**Focus:** a b");
    expect(out).toContain("**Reflection:** c d");
    expect(out).not.toContain("Mood");
  });
});

describe("parseToday", () => {
  it("round-trips what mergeToday wrote", () => {
    const full = { focus: "Ship it", mood: 2, reflection: "Long one" };
    expect(parseToday(mergeToday("# Hi\n", full))).toEqual(full);
  });

  it("returns an empty entry for a note without the block", () => {
    expect(parseToday("# Just notes\n")).toEqual({ focus: "", mood: null, reflection: "" });
  });

  it("ignores an unknown mood", () => {
    const raw = "<!-- luna:today -->\n**Mood:** ecstatic\n<!-- /luna:today -->\n";
    expect(parseToday(raw).mood).toBeNull();
  });

  it("reads the 1 to 10 scale, and the old words as 2 to 10", () => {
    expect(["rough", "Low", "okay", "good", "great"].map(toMood)).toEqual([2, 4, 6, 8, 10]);
    expect(["1", "7/10", "10 / 10", 3].map(toMood)).toEqual([1, 7, 10, 3]);
    expect(["0", "11", "7.5", "7/5", "", null, undefined].map(toMood)).toEqual(Array(7).fill(null));
    expect(parseToday("<!-- luna:today -->\n**Mood:** okay\n<!-- /luna:today -->").mood).toBe(6);
    expect([1, 2, 3, 6, 7, 10].map(moodWord)).toEqual(["rough", "rough", "low", "okay", "good", "great"]);
  });
});

describe("mood tags and note", () => {
  it("round-trips tags and a note, and leaves them out of the note when empty", () => {
    const full = { ...entry, moodTags: ["tired", "social"], moodNote: "Late night\nout" };
    const out = mergeToday(null, full);
    expect(out).toContain("**Mood:** 8/10\n**Mood tags:** tired, social\n**Mood note:** Late night out");
    expect(parseToday(out)).toEqual({ ...full, moodNote: "Late night out" });
    expect(mergeToday(null, { ...entry, moodTags: [], moodNote: " " })).not.toContain("Mood tags");
  });

  it("reads hand-written tags in any case, and does not take them for the mood", () => {
    const parsed = parseToday("<!-- luna:today -->\n**Mood tags:** Tired , ,Gym\n<!-- /luna:today -->");
    expect(parsed.moodTags).toEqual(["tired", "gym"]);
    expect(parsed.mood).toBeNull();
  });
});

describe("journal notes", () => {
  it("round-trips habit notes and multi-line trading notes", () => {
    const full: TodayEntry = {
      ...entry,
      reflection: "Fine",
      habitNotes: { Run: "5k, felt slow", Read: "" },
      tradingNotes: "Long ES at open\n**Focus:** not a field\n\nStopped out",
    };
    const out = mergeToday(null, full);
    expect(out).toContain("**Habit note — Run:** 5k, felt slow");
    expect(out).not.toContain("Habit note — Read");
    const parsed = parseToday(out);
    expect(parsed.focus).toBe("Ship the Orbit");
    expect(parsed.habitNotes).toEqual({ Run: "5k, felt slow" });
    expect(parsed.tradingNotes).toBe("Long ES at open\n**Focus:** not a field\n\nStopped out");
  });
});

describe("slept", () => {
  it("round-trips across midnight, by hand and as an estimate", () => {
    const slept = { from: "23:40", to: "07:10", hours: 7.5 };
    const out = mergeToday(null, { ...entry, slept });
    expect(out).toContain("**Slept:** 23:40 to 07:10 (7.5 h)\n");
    expect(parseToday(out).slept).toEqual(slept);
    const guess = mergeToday(out, { ...entry, slept: { ...slept, estimate: true } });
    expect(guess).toContain("(7.5 h, estimate)");
    expect(parseToday(guess).slept).toEqual({ ...slept, estimate: true });
    expect(parseToday(mergeToday(out, { ...entry, slept: null }))).not.toHaveProperty("slept");
  });

  it("recounts the hours when the times were edited in the note", () => {
    expect(parseToday(mergeToday(null, entry).replace("**Mood:**", "**Slept:** 01:00 to 09:00 (3 h)\n**Mood:**")).slept).toEqual({ from: "01:00", to: "09:00", hours: 8 });
  });
});

describe("rebaseEntry", () => {
  it("keeps what was typed and takes the rest from the newer note", () => {
    const was: TodayEntry = { focus: "Old", mood: null, reflection: "", moodTags: ["tired"] };
    const note: TodayEntry = { focus: "Old", mood: 10, reflection: "Written elsewhere" };
    expect(rebaseEntry({ ...was, focus: "Typed" }, was, note)).toEqual({ focus: "Typed", mood: 10, reflection: "Written elsewhere" });
  });
});
