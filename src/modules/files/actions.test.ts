import { beforeEach, describe, expect, it, vi } from "vitest";

const { createNoteNative, writeNote, openTerminal, setTerminalTarget, NativeVaultError } = vi.hoisted(() => ({
  createNoteNative: vi.fn(),
  writeNote: vi.fn(),
  openTerminal: vi.fn(async () => ({ id: 7 })),
  setTerminalTarget: vi.fn(),
  NativeVaultError: class extends Error {
    constructor(message: string, readonly code: string) {
      super(message);
    }
  },
}));
vi.mock("@/lib/vaultNative", () => ({ createNoteNative, NativeVaultError }));
vi.mock("@/modules/taskbar/note", () => ({ writeNote }));
vi.mock("@/lib/terminalNative", () => ({ openTerminal }));
vi.mock("@/lib/appUi", () => ({ appUi: { setTerminalTarget } }));

const { runFilesAction } = await import("./actions");

beforeEach(() => vi.clearAllMocks());

describe("what Luna Files asks of Luna", () => {
  it("makes notes of text under a free name and attaches the rest to today's note", async () => {
    createNoteNative.mockRejectedValueOnce(new NativeVaultError("taken", "conflict")).mockResolvedValue({});
    await runFilesAction({ type: "vault", files: ["C:\\a.pdf"], notes: [{ name: "plan", text: "# Plan" }] });
    expect(createNoteNative.mock.calls.map(([n]) => [n.path, n.overwrite])).toEqual([["Inbox/plan.md", false], ["Inbox/plan-2.md", false]]);
    expect(writeNote).toHaveBeenCalledWith({ file: "", tags: [], text: "", attachments: ["C:\\a.pdf"] });
  });

  it("does not touch today's note when there is only text, and passes a failure on", async () => {
    createNoteNative.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("no vault"));
    const one = { type: "vault" as const, files: [], notes: [{ name: "a", text: "" }] };
    await runFilesAction(one);
    expect(writeNote).not.toHaveBeenCalled();
    await expect(runFilesAction(one)).rejects.toThrow("no vault");
  });

  it("opens a terminal in the folder and shows it", async () => {
    await runFilesAction({ type: "terminal", paths: ["C:\\Work"] });
    expect(openTerminal).toHaveBeenCalledWith(80, 24, "C:\\Work");
    expect(setTerminalTarget).toHaveBeenCalledWith(7);
  });
});
