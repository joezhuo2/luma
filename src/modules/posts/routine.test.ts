import { beforeEach, describe, expect, it, vi } from "vitest";

const vault = vi.hoisted(() => ({ path: "C:\\vault" as string | null }));
const notes = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/native/vaultNative", async (original) => ({ ...(await original<typeof import("@/lib/native/vaultNative")>()), getVaultStatus: async () => ({ path: vault.path }) }));
vi.mock("@/lib/obsidian/noteFiles", () => ({
  readNoteOrNull: async (path: string) => (notes.has(path) ? { content: notes.get(path) } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => void notes.set(path, change(notes.get(path) ?? null)),
}));

import { MAX_TO_ANALYSE } from "./analysis";
import { postFrom } from "./model";
import { chatPrompt, followUp, latestRun, readyRoutine, routineNote, runPrompt, vaultFolder } from "./routine";
import { OLD, OWN } from "./testFolders";

const synced = { changes: [], added: 0, updated: 0, comments: 0, replies: 0, signedOut: [], problems: [] };

beforeEach(() => {
  vault.path = "C:\\vault";
  notes.clear();
});

const examples = (text: string) => [...text.matchAll(/```\n([\s\S]+?)```/g)].map((m) => m[1]);

describe("routine", () => {
  it("shows note formats The Signal can read", () => {
    expect(postFrom("Posts/2026-12-26-a.md", examples(routineNote(OLD))[0])).toMatchObject({ platform: "x", status: "draft", opening: "list", drafted_by: "assistant", media: "The image or recording to make, in one or two sentences", first_comment: "The first comment the user adds under the post right after posting", hold_until: "When to post that answer" });
    const prompt = runPrompt(OLD, "x", "", new Date(2026, 11, 27, 9), { result: synced, items: [] });
    expect(prompt).toContain("Follow Posts/_routine.md in this vault. It is Sunday 2026-12-27T09:00.");
    expect(postFrom("Posts/2026-12-26-b.md", examples(prompt)[1])).toMatchObject({ kind: "comment", status: "draft", to: "@name", about: "What they wrote, on one line", options: ["The other wording, whole"] });
  });

  it("sends every run and follow-up to the writing skills first", () => {
    for (const prompt of [runPrompt(OLD, "x", "", new Date(2026, 11, 27, 9), { result: synced, items: [] }), followUp(OLD, "Why?", "x")]) {
      expect(prompt).toContain("load the writing skills with the Skill tool");
      expect(prompt).toContain("Posts/_lessons.md, with its Rules section first");
    }
  });

  it("puts Luna's card rules above the user's own routine, in a run and in every follow-up", () => {
    for (const prompt of [runPrompt(OLD, "x", "", new Date(2026, 11, 27, 9), { result: synced, items: [] }), followUp(OLD, "Why?", "x")]) {
      expect(prompt).toContain("They win wherever the routine note");
      expect(prompt).toContain("Your message in the chat holds only what belongs to no card");
      expect(examples(prompt)).toHaveLength(2);
    }
  });

  it("asks for an analysis of only what is new, and says what the sync missed", () => {
    const prompt = (items: string[], result: Parameters<typeof runPrompt>[4]["result"] = synced) => runPrompt(OLD, "x", "", new Date(2026, 11, 27, 9), { result, items });
    expect(prompt(["- `1 · 5 views`: new"])).toContain("To analyse:\n\n- `1 · 5 views`: new");
    expect(prompt(["- a"])).toContain('Update the "What I learned" section of Posts/_lessons.md');
    expect(prompt([])).toContain("Do not analyse them again");
    expect(prompt([])).toContain("Do not open Chrome to read them again");
    const missed = prompt([], { ...synced, signedOut: ["x", "linkedin"], problems: ["X comments: too slow", "LinkedIn comments: too slow"] });
    expect(missed).toContain("- X: not signed in, so nothing was read.\n- X comments: too slow");
    expect(missed).not.toContain("LinkedIn comments: too slow");
    expect(prompt([], null)).toContain("The sync failed");
    const many = prompt(Array.from({ length: MAX_TO_ANALYSE + 2 }, (_, i) => `- item ${i};`));
    expect(many).not.toContain(`- item ${MAX_TO_ANALYSE};`);
    expect(many).toContain("2 older ones wait for the next run.");
  });

  it("keeps a run to its own site, next to a run of the other one", () => {
    const prompt = runPrompt(OWN, "linkedin", "", new Date(2026, 11, 27, 9), { result: synced, items: ["- a"] });
    expect(prompt).toContain("What should today's LinkedIn posts and comments be");
    expect(prompt).toContain("This run is only for LinkedIn. X has a run of its own");
    expect(prompt).toContain("begin each line you add with **LinkedIn**");
    expect(prompt).toContain("https://www.linkedin.com/notifications/");
    expect(prompt).not.toContain("x.com/notifications");
    expect(prompt).not.toContain("career/x/_");
  });

  it("makes the notes once and keeps the user's own steps", async () => {
    expect(await readyRoutine(OLD)).toBe("Posts/_routine.md");
    notes.set("Posts/_routine.md", "mine");
    expect(await readyRoutine(OLD)).toBeNull();
    expect(notes.get("Posts/_routine.md")).toBe("mine");
    expect(notes.has("Posts/_priorities.md")).toBe(true);
  });

  it("reads the newest day of the log", () => {
    expect(latestRun("# Log\r\n\r\n## 2026-12-26\r\nSkip today.\n\n### Comments\n- One\n\n## 2026-12-25\nOld")).toEqual({ day: "2026-12-26", text: "Skip today.\n\n### Comments\n- One" });
    expect(latestRun("nothing yet")).toBeNull();
    expect(latestRun(null)).toBeNull();
  });

  it("needs a vault", async () => {
    vault.path = null;
    await expect(vaultFolder()).rejects.toThrow("Connect your vault");
  });
});

describe("the vault has a folder per site", () => {
  it("sends every prompt to the guide of its site, and where to keep what it learns", () => {
    const chat = chatPrompt(OWN, "Write one", "linkedin", new Date(2026, 11, 27, 9), "The user:\nEarlier");
    for (const prompt of [runPrompt(OWN, "linkedin", "", new Date(2026, 11, 27, 9), { result: synced, items: [] }), chat, followUp(OWN, "Why?", "linkedin")]) {
      expect(prompt).toContain("career/linkedin/_guide.md first");
      expect(prompt).toContain("rules in career/linkedin/_rules.md");
      expect(prompt).not.toContain("[object");
    }
    expect(chat).toContain("wait for the answer");
    expect(chat).toContain("The chat so far:\n\nThe user:\nEarlier");
    expect(chat.endsWith("The user says:\nWrite one")).toBe(true);
    expect(runPrompt(OWN, "linkedin", "", new Date(2026, 11, 27, 9), { result: synced, items: [] })).toContain("Follow career/signal/_routine.md");
  });
});
