import { describe, expect, it } from "vitest";
import { splitNote } from "@/lib/frontmatter";
import { composeUrl, editPost, EMPTY_POST, heavyEdit, needsResults, parseCount, postFrom, postLength, postNote, postSlug, type Post } from "./model";
import { nextCheck, postAlerts } from "./queue";

const NOW = new Date(2026, 11, 26, 14, 0);
const post = (over: Partial<Post>): Post => ({ ...EMPTY_POST, path: "Posts/a.md", text: "Hello", date: "", ...over });

describe("post notes", () => {
  it("reads what it writes", () => {
    const fields = { ...EMPTY_POST, status: "queued" as const, scheduled: "2026-12-27T09:00", idea: "idea: one", opening: "puzzle" as const, check: ["3.8"] };
    expect(postFrom("Posts/a.md", postNote(fields, "Line one\n\n- 2\n"))).toEqual({ ...fields, path: "Posts/a.md", text: "Line one\n\n- 2", date: "2026-12-27T09:00" });
  });

  it("keeps unknown fields, and the text unless a new one is given", () => {
    const raw = "---\ntype: post\nseries: engine\nviews: 1,204\n---\nMy text\n";
    const next = editPost(raw, { status: "posted", posted_at: "2026-12-26T14:00" });
    expect(splitNote(next)).toEqual({ data: { type: "post", series: "engine", views: "1,204", status: "posted", posted_at: "2026-12-26T14:00" }, body: "My text\n" });
    expect(postFrom("a.md", next)?.views).toBe(1204);
    expect(splitNote(editPost(raw, { views: 0 }, "New")).data.views).toBe(0);
    expect(splitNote(editPost(raw, { views: 0 }, "New")).body).toBe("New\n");
    expect(() => editPost(null, {})).toThrow("no longer in your vault");
  });

  it("ignores other notes and broken frontmatter", () => {
    expect(postFrom("a.md", "---\ntype: post-lessons\n---\n")).toBeNull();
    expect(postFrom("a.md", "---\ntype: [\n---\n")).toBeNull();
  });

  it.each([["215", 215], ["1.2k", 1200], ["1,204", 1204], ["3M", 3_000_000], ["", null], ["-4", null], ["many", null]])("reads %s views", (text, value) => expect(parseCount(text)).toBe(value));

  it("names a note after its idea", () => {
    expect(postSlug({ idea: "Why Rust?" }, "x", "2026-12-26")).toBe("2026-12-26-why-rust");
    expect(postSlug({ idea: "" }, "🎉", "2026-12-26")).toBe("2026-12-26-post");
  });
});

describe("sending", () => {
  it("counts a link as X does", () => {
    expect(postLength("x", `see https://example.com/${"a".repeat(90)}`)).toBe(27);
    expect(postLength("x", "🎉")).toBe(1);
  });

  it("fills the composer, or leaves a long text to be pasted", () => {
    expect(composeUrl("x", "a & b?")).toEqual({ url: "https://x.com/intent/post?text=a%20%26%20b%3F", filled: true });
    expect(composeUrl("linkedin", "hi").url).toBe("https://www.linkedin.com/feed/?shareActive=true&text=hi");
    expect(composeUrl("linkedin", "é".repeat(1000))).toEqual({ url: "https://www.linkedin.com/feed/?shareActive=true", filled: false });
  });
});

it("tells a rewrite from a small fix", () => {
  expect(heavyEdit("I made the kernel three times faster this week", "I made the kernel 3 times faster this week")).toBe(false);
  expect(heavyEdit("I made the kernel three times faster this week", "Guess which change did nothing at all")).toBe(true);
});

it("asks for results from the second day", () => {
  const posts = [post({ path: "old", status: "posted", posted_at: "2026-12-24T13:00" }), post({ path: "new", status: "posted", posted_at: "2026-12-25T13:00" }), post({ path: "done", status: "posted", posted_at: "2026-12-01T13:00", views: 0 })];
  expect(needsResults(posts, NOW).map((p) => p.path)).toEqual(["old"]);
});

describe("queue reminders", () => {
  const queued = (scheduled: string, path = scheduled) => post({ path, status: "queued", scheduled });

  it("reminds of what is due today, not of old or unqueued posts", () => {
    const posts = [queued("2026-12-26T14:00"), queued("2026-12-26T14:01"), queued("2026-12-24T14:00"), post({ status: "draft", scheduled: "2026-12-26T13:00" })];
    expect(postAlerts(posts, NOW).map((a) => a.key)).toEqual(["post:2026-12-26T14:00:2026-12-26T14:00"]);
  });

  it("sleeps until the next one", () => {
    expect(nextCheck([queued("2026-12-26T15:00"), queued("2026-12-26T14:30")], NOW, false)).toBe(30 * 60_000);
    expect(nextCheck([queued("2027-12-26T15:00")], NOW, false)).toBe(2 ** 31 - 1);
    expect(nextCheck([], NOW, true)).toBeNull();
    expect(nextCheck([queued("2026-12-26T13:00")], NOW, false)).toBeNull();
    expect(nextCheck([queued("2026-12-26T13:00")], NOW, true)).toBe(15 * 60_000);
  });
});
