import { describe, expect, it } from "vitest";
import type { AiStreamEvent } from "@/lib/ai/ai";
import { hideMapNotes, mergeTopicMap, parseMapNotes, parseTopicMap } from "./topicMap";

const files = [
  { path: "textbooks/book.pdf", title: "Calculus book", type: "textbook", count: 600 },
  { path: "slides/w1.pdf", title: "Week 1", type: "slides", count: 20 },
];

describe("topic map", () => {
  it("lists every file, adds what was read, and keeps it on the next update", () => {
    const first = mergeTopicMap(null, "MATH117", files, new Map([["textbooks/book.pdf", { overview: "All of calculus", pages: { "40-44": "Limits", "12": "Functions" } }]]));
    expect(first).toContain("type: topic-map");
    expect(first).toContain("## Week 1\n\n`slides/w1.pdf` · slides · 20 pages\n\n_Not explored yet._");
    expect(first.indexOf("- p. 12: Functions")).toBeLessThan(first.indexOf("- p. 40-44: Limits"));

    const edited = `${first}\n## My own notes\n\nAsk the prof about page 9.\n`;
    const second = mergeTopicMap(edited, "MATH117", files, new Map([["textbooks/book.pdf", { pages: { "90": "Series" } }]]));
    const { entries } = parseTopicMap(second);
    expect(entries.get("textbooks/book.pdf")).toMatchObject({ overview: "All of calculus", count: 600 });
    expect([...entries.get("textbooks/book.pdf")!.pages]).toEqual([["12", "Functions"], ["40-44", "Limits"], ["90", "Series"]]);
    expect(second).toContain("## My own notes\n\nAsk the prof about page 9.");
    expect(mergeTopicMap(second, "MATH117", files, new Map())).toBe(second);
  });

  it("drops files that are gone", () => {
    const raw = mergeTopicMap(null, "MATH117", files, new Map());
    expect(mergeTopicMap(raw, "MATH117", files.slice(0, 1), new Map())).not.toContain("Week 1");
  });

  it("ignores malformed notes", () => {
    expect(parseMapNotes([1])).toEqual({});
    expect(parseMapNotes({ r1: { overview: 4, pages: { "1 – 3": " a\nb ", intro: "x", "5": 2 } }, r2: "no" })).toEqual({ r1: { pages: { "1-3": "a b" } } });
  });
});

describe("hideMapNotes", () => {
  const run = (chunks: string[]) => {
    const out: AiStreamEvent[] = [];
    const hidden = hideMapNotes((e) => out.push(e));
    for (const text of chunks) hidden.onEvent({ type: "text", text });
    hidden.onEvent({ type: "done", truncated: false });
    return { shown: out.map((e) => (e.type === "text" ? e.text : "")).join(""), notes: hidden.notes() };
  };

  it("keeps the block out of the answer even when its tag is split across chunks", () => {
    expect(run(["If a < b", " then.\n<topic", "-map>{\"r1\"", ":{}}</topic-map>"])).toEqual({ shown: "If a < b then.\n", notes: '{"r1":{}}' });
  });

  it("shows text that only looked like the tag", () => {
    expect(run(["a <topic"])).toEqual({ shown: "a <topic", notes: "" });
  });
});
