import { describe, expect, it } from "vitest";
import { splitNote } from "@/lib/obsidian/frontmatter";
import { section } from "@/modules/jobs/noteBody";
import { learnDelay, lessonsNote, median, numbers, numbersText, readLessons } from "./lessons";
import { EMPTY_POST, type Post } from "./model";

let n = 0;
const post = (views: number | null, over: Partial<Post> = {}): Post => ({ ...EMPTY_POST, path: `p${n++}.md`, date: "2026-12-20T10:00", text: `Post ${views}`, status: "posted", views, ...over });

const POSTS = [
  post(369, { opening: "list" }),
  post(170, { opening: "list" }),
  post(215, { opening: "comparison" }),
  post(17, { opening: "mechanism" }),
  post(55, { opening: "mechanism", platform: "linkedin", text: "x".repeat(800) }),
  post(null),
  post(900, { status: "draft" }),
  post(null, { status: "dropped", text: "A dull changelog", opening: "mechanism" }),
];

describe("lessons maths", () => {
  it("takes the median of odd and even counts", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("counts only posted posts with views, split by platform", () => {
    const r = numbers(POSTS);
    expect(r.rated).toHaveLength(5);
    expect(r.openings).toEqual([
      { label: "List, X", count: 2, median: 269.5 },
      { label: "Comparison, X", count: 1, median: 215 },
      { label: "Mechanism, LinkedIn", count: 1, median: 55 },
      { label: "Mechanism, X", count: 1, median: 17 },
    ]);
    expect(r.best.map((p) => p.views)).toEqual([369, 215, 170]);
    expect(r.worst.map((p) => p.views)).toEqual([17, 55]);
    expect(r.lengths.map((g) => g.label)).toContain("Over 700 characters, LinkedIn");
  });

  it("never lists a post as both best and worst", () => {
    const r = numbers([post(10)]);
    expect([r.best.length, r.worst.length]).toEqual([1, 0]);
    expect(numbersText(numbers([]))).toBe("No posts with views yet.");
  });

  it("writes the numbers without an AI and keeps the old lessons and the user's text", () => {
    const first = lessonsNote(null, POSTS, { works: ["Lists"], fails: [], next: ["Puzzle"] }, "2026-12-25");
    const second = lessonsNote(`${first}\n## My own\n\nkeep\n`, POSTS, null, "2026-12-26");
    const { data, body } = splitNote(second);
    expect(data).toEqual({ type: "post-lessons", updated: "2026-12-26" });
    expect(section(body, "My own")).toBe("keep");
    expect(section(body, "Numbers")).toContain("- List, X: median 270 views over 2 posts");
    expect(section(body, "Dropped and rewritten")).toContain("A dull changelog");
    expect(readLessons(second)).toEqual({ learned: "**Works**\n\n- Lists\n\n**Try next**\n\n- Puzzle", updated: "2026-12-26" });
  });

  it("learns at most once an hour, even after the clock moved back", () => {
    const hour = 3_600_000;
    expect(learnDelay(0, 10 * hour, 5000)).toBe(5000);
    expect(learnDelay(10 * hour - 60_000, 10 * hour, 5000)).toBe(hour - 60_000);
    expect(learnDelay(99 * hour, 10 * hour, 5000)).toBe(hour);
  });
});
