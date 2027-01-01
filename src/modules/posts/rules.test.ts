import { beforeEach, describe, expect, it, vi } from "vitest";
import { splitNote } from "@/lib/obsidian/frontmatter";
import { section } from "@/modules/jobs/noteBody";

const ai = vi.hoisted(() => ({ asked: [] as string[], reply: "" }));
const claude = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("@/lib/ai/ai", async (original) => ({
  ...(await original<typeof import("@/lib/ai/ai")>()),
  askAi: async (input: { messages: { content: string }[] }) => {
    ai.asked.push(input.messages[0].content);
    return ai.reply;
  },
}));
vi.mock("@/hooks/useVault", async (original) => ({
  ...(await original<typeof import("@/hooks/useVault")>()),
  fetchRawNote: async (path: string) => ({ path, content: "- Lead with the number\n- No hashtags", mtime: 1 }),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (_: string, args: unknown) => {
    claude.calls.push(args);
    return { text: "User: my X post flopped, sk-abcdefghijklmnopqrstuvwx", messages: 1, cut: true };
  },
}));

import { findRules, fitSources } from "./importRules";
import { lessonsNote, readLessons } from "./lessons";
import { parseRules } from "./postsAi";
import { addRules, bulletLines, isAboutPosts, newRules, readRules } from "./rules";

beforeEach(() => {
  ai.asked = [];
  claude.calls = [];
});

describe("rules", () => {
  it("takes bullet and numbered lines, not code or prose", () => {
    expect(bulletLines("Intro\n- One\n  * Two\n3. Three\n- [x] Four\n```\n- code\n```\n-- no")).toEqual(["One", "Two", "Three", "Four"]);
  });

  it("drops repeats that differ only in case and marks", () => {
    expect(newRules(["No hashtags.", "no hashtags", "Short lines", "  "], ["Short  lines!"])).toEqual(["No hashtags."]);
  });

  it("finds notes about posts by name", () => {
    expect(["career/x-scoreboard.md", "career/linkedin-and-x-posts.md", "career/post-queue.md"].every(isAboutPosts)).toBe(true);
    expect(["posts/trade-log.md", "me/postgres.md", "me/github.md", "Observatory/COMM101/post-reading.md"].some(isAboutPosts)).toBe(false);
  });

  it("keeps the user's rules when the lessons are written again", () => {
    const first = addRules(null, ["No hashtags"]);
    expect(readLessons(first).updated).toBe("");
    const learned = lessonsNote(first, [], { works: ["Lists"], fails: [], next: [] }, "2026-12-26");
    const second = addRules(learned, ["no hashtags", "Lead with the number"]);
    expect(readRules(second)).toEqual(["No hashtags", "Lead with the number"]);
    expect(section(splitNote(second).body, "What I learned")).toContain("Lists");
    expect(addRules(second, ["No hashtags"])).toBe(second);
  });

  it("reads an AI reply as an object or a list, and refuses anything else", () => {
    expect(parseRules('{"rules": ["- Ask a question", 4, ""]}')).toEqual(["Ask a question"]);
    expect(parseRules('["One"]')).toEqual(["One"]);
    expect(() => parseRules('{"works": []}')).toThrow("no list of rules");
  });
});

describe("findRules", () => {
  const picked = { notes: ["career/x-scoreboard.md"], files: [{ name: "a.txt", text: "1. Post at noon" }], pasted: "- Lead with the number", folders: ["p"], known: ["No hashtags"] };

  it("takes bullets as they are without an AI, and leaves sessions alone", async () => {
    expect(await findRules({ ...picked, ai: null })).toEqual({ rules: ["Lead with the number", "Post at noon"], cut: false });
    expect(claude.calls).toEqual([]);
    expect(ai.asked).toEqual([]);
  });

  it("sends the picked text without keys and returns only new rules", async () => {
    ai.reply = '{"rules": ["No hashtags", "Post at noon"]}';
    expect(await findRules({ ...picked, ai: { provider: "claude" } })).toEqual({ rules: ["Post at noon"], cut: true });
    expect(claude.calls).toEqual([{ folders: ["p"] }]);
    expect(ai.asked[0]).toContain("my X post flopped, [key]");
    expect(ai.asked[0]).not.toContain("sk-abc");
  });

  it("cuts what does not fit and says so", () => {
    const { sources, cut } = fitSources([{ name: "a", text: "x".repeat(30), max: 10 }, { name: "b", text: " ", max: 10 }]);
    expect(sources.map((s) => [s.name, s.text.length])).toEqual([["a", 10]]);
    expect(cut).toBe(true);
  });
});
