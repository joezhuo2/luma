import { beforeEach, describe, expect, it, vi } from "vitest";

const vault = vi.hoisted(() => ({ path: "C:\\vault" as string | null }));
const notes = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/vaultNative", async (original) => ({ ...(await original<typeof import("@/lib/vaultNative")>()), getVaultStatus: async () => ({ path: vault.path }) }));
vi.mock("@/lib/noteFiles", () => ({
  readNoteOrNull: async (path: string) => (notes.has(path) ? { content: notes.get(path) } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => void notes.set(path, change(notes.get(path) ?? null)),
}));

import { postFrom } from "./model";
import { latestRun, readyRoutine, routineNote, runPrompt, vaultFolder } from "./routine";

beforeEach(() => {
  vault.path = "C:\\vault";
  notes.clear();
});

const example = (text: string) => /```\n([\s\S]+?)```/.exec(text)![1];

describe("routine", () => {
  it("shows note formats The Signal can read", () => {
    expect(postFrom("Posts/2026-12-26-a.md", example(routineNote("Posts")))).toMatchObject({ platform: "x", status: "draft", opening: "list", drafted_by: "assistant", media: "The image or recording to make, in one or two sentences" });
    const prompt = runPrompt("Posts", "", new Date(2026, 11, 27, 9));
    expect(prompt).toContain("Follow Posts/_routine.md in this vault. It is Sunday 2026-12-27T09:00.");
    expect(postFrom("Posts/2026-12-26-b.md", example(prompt))).toMatchObject({ kind: "comment", status: "draft", to: "@name", target: "link to the comment or post it answers", about: "What they wrote, on one line" });
  });

  it("makes the notes once and keeps the user's own steps", async () => {
    expect(await readyRoutine("Posts")).toBe("Posts/_routine.md");
    notes.set("Posts/_routine.md", "mine");
    expect(await readyRoutine("Posts")).toBeNull();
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
