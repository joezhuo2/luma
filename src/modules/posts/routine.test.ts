import { beforeEach, describe, expect, it, vi } from "vitest";

const shell = vi.hoisted(() => ({ asked: [] as { shell?: string; dir?: string; run?: string }[], vault: "C:\\vault" as string | null }));
const notes = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/terminalNative", () => ({ openTerminalWindow: async (ask: (typeof shell.asked)[number]) => void shell.asked.push(ask) }));
vi.mock("@/lib/vaultNative", async (original) => ({ ...(await original<typeof import("@/lib/vaultNative")>()), getVaultStatus: async () => ({ path: shell.vault }) }));
vi.mock("@/lib/noteFiles", () => ({
  readNoteOrNull: async (path: string) => (notes.has(path) ? { content: notes.get(path) } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => void notes.set(path, change(notes.get(path) ?? null)),
}));

import { postFrom } from "./model";
import { latestRun, routineCommand, routineNote, runRoutine } from "./routine";

beforeEach(() => {
  shell.asked = [];
  shell.vault = "C:\\vault";
  notes.clear();
});

describe("routine", () => {
  it("never puts characters the shell would read into the command", () => {
    const command = routineCommand("career/posts");
    expect(command).toContain("Follow career/posts/_routine.md in this vault.\"");
    expect(command).toMatch(/^Remove-Item Env:ANTHROPIC_API_KEY.*Start-Process chrome.*claude --chrome "/);
    expect(command).not.toContain("\n");
    for (const bad of ['a"; rm x', "a$(x)", "a`b", "a%b%"]) expect(routineCommand(bad)).toContain("the _routine.md note in my posts folder");
  });

  it("shows a draft format The Signal can read", () => {
    const example = /```\n([\s\S]+?)```/.exec(routineNote("Posts"))![1];
    expect(postFrom("Posts/2026-12-26-a.md", example)).toMatchObject({ platform: "x", status: "draft", opening: "list", drafted_by: "assistant", media: "The image or recording to make, in one or two sentences" });
  });

  it("makes the note once, keeps the user's own steps, and runs in the vault", async () => {
    expect(await runRoutine("Posts")).toEqual({ created: "Posts/_routine.md" });
    notes.set("Posts/_routine.md", "mine");
    expect(await runRoutine("Posts")).toEqual({ created: null });
    expect(shell.asked[1]).toEqual({ shell: "powershell", dir: "C:\\vault", run: routineCommand("Posts") });
    expect(notes.get("Posts/_routine.md")).toBe("mine");
  });

  it("reads the newest day of the log", () => {
    expect(latestRun("# Log\r\n\r\n## 2026-12-26\r\nSkip today.\n\n### Comments\n- One\n\n## 2026-12-25\nOld")).toEqual({ day: "2026-12-26", text: "Skip today.\n\n### Comments\n- One" });
    expect(latestRun("nothing yet")).toBeNull();
    expect(latestRun(null)).toBeNull();
  });

  it("needs a vault", async () => {
    shell.vault = null;
    await expect(runRoutine("Posts")).rejects.toThrow("Connect your vault");
  });
});
