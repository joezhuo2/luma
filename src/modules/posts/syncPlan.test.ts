import { describe, expect, it } from "vitest";
import { EMPTY_POST, type Post } from "./model";
import { planSync, seenAt, type SeenPost } from "./syncPlan";

const now = new Date(2026, 11, 26, 12, 0);
const A = "2000000000000000000";
const B = "2000000000000000001";
const seen = (over: Partial<SeenPost> = {}): SeenPost => ({ id: A, text: "Kernel 3x faster, engine 0%.", views: 145, likes: 3, comments: 1, ...over });
const post = (over: Partial<Post> = {}): Post => ({ ...EMPTY_POST, path: "Posts/a.md", text: "Kernel 3x faster, engine 0%.", date: "", ...over });

describe("syncing posts", () => {
  it("reads the time from the id", () => {
    expect(Math.abs(new Date(seenAt("x", "1541867383446319107")).getTime() - Date.parse("2022-06-28T19:26:00Z"))).toBeLessThan(24 * 3_600_000);
    expect(new Date(seenAt("linkedin", "7400000000000000000")).getFullYear()).toBe(2025);
  });

  it("adds a post it does not know, once", () => {
    const { adds, edits } = planSync([], "x", [seen(), seen()], now);
    expect(edits).toEqual([]);
    expect(adds).toHaveLength(1);
    expect(adds[0].fields).toMatchObject({ platform: "x", status: "posted", views: 145, likes: 3, comments: 1, read_at: "2026-12-26T12:00", url: `https://x.com/i/status/${A}` });
  });

  it("updates by link, then by text, and turns a draft you posted into a posted one", () => {
    const known = post({ path: "1", text: "Edited since", status: "posted", posted_at: "2026-12-14T09:00", url: `https://x.com/joe/status/${A}` });
    const draft = post({ path: "2", text: "kernel 3x faster, engine 0%" });
    const { edits, adds } = planSync([draft, known], "x", [seen(), seen({ id: B })], now);
    expect(adds).toEqual([]);
    expect(edits.map((e) => e.path)).toEqual(["1", "2"]);
    expect(edits[0].fields).toMatchObject({ posted_at: "2026-12-14T09:00", url: known.url, views: 145 });
    expect(edits[1].fields).toMatchObject({ status: "posted", url: `https://x.com/i/status/${B}` });
  });

  it("matches a posted text that is cut short, but not another platform's post", () => {
    const long = "A long story about how the kernel got three times faster while the engine did not move at all, and why.";
    const known = post({ text: long, status: "posted" });
    expect(planSync([known], "x", [seen({ text: long.slice(0, 90) })], now).edits).toHaveLength(1);
    expect(planSync([{ ...known, platform: "linkedin" }], "x", [seen({ text: long })], now).adds).toHaveLength(1);
  });

  it("keeps numbers it could not read and leaves an unchanged note alone", () => {
    const known = post({ status: "posted", posted_at: "2026-12-14T09:00", url: `https://x.com/i/status/${A}`, views: 145, likes: 3, comments: 1 });
    expect(planSync([known], "x", [seen()], now).edits).toEqual([]);
    expect(planSync([known], "x", [seen({ views: null, likes: null, comments: null })], now).edits).toEqual([]);
    expect(planSync([known], "x", [seen({ views: null, likes: 4 })], now).edits[0].fields).not.toHaveProperty("views");
  });
});
