import { beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/obsidian/noteFiles", () => ({
  readNoteOrNull: async (path: string) => (files.has(path) ? { content: files.get(path)!, mtime: 1 } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => {
    const before = files.get(path) ?? null;
    files.set(path, change(before));
    return { path, before, after: files.get(path)! };
  },
}));

import { addStudied, dropStudied, isOld, isPending, linksIn, loadStudied, MAX_STUDIED_TEXT, readStudied, shownStudied, studiedText, type Studied } from "./studied";
import { lessonsOfOthers, recordRule, studyPrompt } from "./studyPrompt";
import { OLD } from "./testFolders";

const today = "2027-01-01";
const xId = (day: string) => String((BigInt(new Date(`${day}T12:00:00`).getTime()) - 1288834974657n) << 22n);
const tweet = (day: string) => `https://x.com/someone/status/${xId(day)}`;
const section = (head: string, fields: Record<string, string>) => `## ${head}\n${Object.entries(fields).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n`;
const noteOf = (...list: string[]) => `---\ntype: post-studied\n---\nIntro\n\n${list.join("\n")}`;
const one = (raw: string): Studied => readStudied(raw)[0];

beforeEach(() => files.clear());

describe("the studied list", () => {
  it("reads every field, the site and the day it was posted", () => {
    const s = one(noteOf(section(tweet("2026-12-20"), { from: "Someone (2K)", numbers: "1M views: usual 5K", studied: today, lasts: "trend", about: "A test", works: "Hook:\n  two lines", use: "Halo", next: "Try it" })));
    expect(s).toMatchObject({ site: "x", posted: "2026-12-20", studied: today, lasts: "trend", numbers: "1M views: usual 5K", works: "Hook: two lines", next: "Try it" });
    expect(one("## https://www.linkedin.com/feed/update/urn:li:activity:7411111111111111111/\n- works: a").site).toBe("linkedin");
    expect(one("## https://www.instagram.com/reel/DhMH-8_ic_4/\r\n- works: a\r\n")).toMatchObject({ site: "instagram", key: "DhMH-8_ic_4", works: "a" });
    expect(one("## Study of 610 posts\n- site: linkedin\n- works: short hooks")).toMatchObject({ site: "linkedin", title: "Study of 610 posts", url: "" });
  });

  it("counts a post once, whatever its address, and keeps the one with a lesson", () => {
    const id = xId("2026-12-20");
    const list = readStudied(noteOf(section(`https://x.com/a/status/${id}?s=20`, { studied: today }), section(`https://twitter.com/i/status/${id}`, { works: "The hook" })));
    expect(list).toHaveLength(1);
    expect(list[0].works).toBe("The hook");
    const raw = addStudied(noteOf(section(tweet("2026-12-20"), { works: "The hook" })), [{ url: `${tweet("2026-12-20")}?t=1` }, { url: tweet("2026-12-21") }, { url: tweet("2026-12-21") }]);
    expect(readStudied(raw).map(isPending)).toEqual([true, false]);
  });

  it("fades a trend after 60 days and keeps what lasts", () => {
    const old = { studied: "2026-10-01", works: "a" };
    const [trend, lasting, passed] = readStudied(noteOf(section(tweet("2026-09-20"), { ...old, lasts: "trend" }), section(tweet("2026-09-21"), { ...old, lasts: "always" }), section(tweet("2026-12-30"), { ...old, lasts: "passed" })));
    expect([trend, lasting, passed].map((s) => isOld(s, today))).toEqual([true, false, true]);
    expect(shownStudied([trend, lasting, passed], "x", today)[0]).toBe(lasting);
    expect(studiedText([trend, lasting, passed], "x", today).split("\n")).toHaveLength(1);
  });

  it("hides a removed post but remembers it, until its link is pasted again", () => {
    const url = tweet("2026-12-20");
    const raw = dropStudied(noteOf(section(url, { works: "a" }), section(tweet("2026-12-21"), { works: "b" })), one(`## ${url}`).key);
    expect(raw).toContain("type: post-studied");
    expect(shownStudied(readStudied(raw), "x", today)).toHaveLength(1);
    expect(readStudied(raw)).toHaveLength(2);
    expect(shownStudied(readStudied(addStudied(raw, [{ url }])), "x", today)).toHaveLength(2);
  });

  it("keeps the text for the AI under its limit, by whole lessons", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ ...one(`## Lesson ${i}\n- site: x\n- works: ${"word ".repeat(60)}`) }));
    const text = studiedText(many, "x", today);
    expect(text.length).toBeLessThanOrEqual(MAX_STUDIED_TEXT);
    expect(text.split("\n").every((l) => l.startsWith("- Lesson"))).toBe(true);
  });

  it("moves the links of the older inspiration note over once", async () => {
    files.set("Posts/_reel-inspiration.md", "---\ntype: reel-inspiration\n---\nIntro\n\n- https://www.instagram.com/reel/DEAbc_-1234/: Hook: a question\n- https://youtu.be/abcdefgh\n");
    const list = await loadStudied(OLD, "instagram");
    expect(list).toMatchObject([{ site: "instagram", works: "Hook: a question" }, { site: "instagram", url: "https://youtu.be/abcdefgh", works: "" }]);
    expect(files.get("Posts/_reel-inspiration.md")).not.toContain("instagram.com");
    const before = files.get("Posts/_studied.md");
    await loadStudied(OLD, "instagram");
    expect(files.get("Posts/_studied.md")).toBe(before);
  });

  it("cleans pasted links", () => {
    expect(linksIn("look https://www.instagram.com/reel/DEAbc_-1234/?igsh=abc== now, https://x.com/a/status/2000000000000000000?s=20.")).toEqual(["https://www.instagram.com/reel/DEAbc_-1234/", "https://x.com/a/status/2000000000000000000"]);
  });
});

describe("the study prompt", () => {
  const now = new Date(2027, 0, 1, 10);
  const known = readStudied(noteOf(section(tweet("2026-12-20"), { from: "Someone", works: "a" })));

  it("looks only for fresh ones, near and far from the user's topics, and lists what to skip", () => {
    for (const site of ["x", "linkedin", "instagram"] as const) {
      const text = studyPrompt({ site, folders: OLD, known, urls: [], now, count: 4 });
      for (const part of ["Only from 2026-12-02 or later", "other subjects", known[0].url, "Posts/_studied.md", "- studied: 2027-01-01", "lasts: passed", "Find up to 4", "at most 16 pages"]) expect(text).toContain(part);
    }
    expect(studyPrompt({ site: "x", folders: OLD, known, urls: [], now, count: 4 })).toContain("since%3A2026-12-02");
  });

  it("studies pasted links of any age in their own section", () => {
    const text = studyPrompt({ site: "x", folders: OLD, known, urls: ["https://x.com/b/status/1"], now, count: 4 });
    expect(text).toContain("whatever its age");
    expect(text).not.toContain("Studied before");
  });

  it("tells Run today to record and not to search", () => {
    expect(recordRule(OLD, ["x", "linkedin"], now)).toContain("do not go looking");
    expect(lessonsOfOthers([{ site: "x", text: "" }, { site: "linkedin", text: "- a" }])).toMatch(/^What the user can take from posts on LinkedIn/);
  });
});
