import { beforeEach, expect, it, vi } from "vitest";

const notes = vi.hoisted(() => new Map<string, string>());
vi.mock("@/hooks/useVault", async (original) => ({
  ...(await original<typeof import("@/hooks/useVault")>()),
  fetchVaultNotes: async () => [...notes.keys()].filter((p) => !p.includes("/_")).map((path) => ({ path, mtime: notes.get(path)!.length, frontmatter: { type: "post" } })),
}));
vi.mock("@/lib/obsidian/noteFiles", () => ({
  readNoteOrNull: async (path: string) => (notes.has(path) ? { content: notes.get(path) } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => void notes.set(path, change(notes.get(path) ?? null)),
}));

import { readyAnalysis, toAnalyse } from "./analysis";
import { commentsNote, type Comment } from "./comments";
import { EMPTY_POST, type Post } from "./model";
import { OLD } from "./testFolders";

const X = "2000000000000000001";
const post = (more: Partial<Post> = {}): Post => ({ ...EMPTY_POST, status: "posted", url: `https://x.com/i/status/${X}`, views: 100, likes: 10, comments: 2, path: "Posts/a.md", text: "Hi", date: "2026-12-26", ...more });
const seen = `- \`${X} · 100 views, 10 likes, 2 comments\`: Number first worked.`;

beforeEach(() => notes.clear());

it("lists a post once, then only when its numbers jump or comments arrive", () => {
  expect(toAnalyse([post()], [], null)).toEqual([`- \`${X} · 100 views, 10 likes, 2 comments\` (X, Posts/a.md): new`]);
  expect(toAnalyse([post()], [], seen)).toEqual([]);
  expect(toAnalyse([post({ views: 140, likes: 14 })], [], seen)).toEqual([]);
  expect(toAnalyse([post({ views: 150 })], [], seen)[0]).toContain("views went from 100 to 150");
  expect(toAnalyse([post({ likes: 15 })], [], seen)[0]).toContain("likes went from 10 to 15");
  expect(toAnalyse([post({ comments: 3 })], [], seen)[0]).toContain("comments went from 2 to 3");
  expect(toAnalyse([post({ views: 40 })], [], seen.replace("100 views", "6 views"))).toEqual([]);
});

it("reads the line without backticks and with Windows line ends", () => {
  expect(toAnalyse([post()], [], `# x\r\n${seen.replace(/`/g, "")}\r\n`)).toEqual([]);
});

it("leaves out drafts, and tells two comments under one LinkedIn post apart", () => {
  const under = (id: string): Comment => ({ platform: "linkedin", at: "2026-12-28T12:00", to: "", text: "hi", views: null, likes: null, replies: null, url: `https://www.linkedin.com/feed/update/urn:li:activity:7543311475977748480?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A7543311475977748480%2C${id}%29` });
  const lines = toAnalyse([post({ status: "draft" })], [under("7543369794914471936"), under("7543369794914471937")], "- `7543369794914471936 · 0 views, 0 likes, 0 comments`: Fine.");
  expect(lines).toEqual(["- `7543369794914471937 · 0 views, 0 likes, 0 comments` (LinkedIn, comment): new"]);
});

it("makes the note, refreshes the numbers, keeps the lessons and survives a broken comments note", async () => {
  notes.set("Posts/a.md", `---\ntype: post\nplatform: x\nstatus: posted\nurl: https://x.com/i/status/${X}\nviews: 100\n---\nHi`);
  notes.set("Posts/_lessons.md", "---\ntype: post-lessons\n---\n## What I learned\n\nNumbers first.\n");
  notes.set("Posts/_comments.md", commentsNote(null, [{ platform: "x", at: "2026-12-28T12:00", to: "@a", text: "yo", views: 3, likes: 0, replies: 0, url: "https://x.com/i/status/2000000000000000002" }]));
  expect(await readyAnalysis(OLD, "x")).toHaveLength(2);
  expect(notes.get("Posts/_analysis.md")).toContain("type: post-analysis");
  expect(notes.get("Posts/_lessons.md")).toContain("1 post with views, median 100 views.");
  expect(notes.get("Posts/_lessons.md")).toContain("Numbers first.");
  notes.set("Posts/_comments.md", "---\na: [\n---\n");
  notes.set("Posts/_lessons.md", "---\na: [\n---\n");
  expect(await readyAnalysis(OLD, "x")).toHaveLength(1);
});
