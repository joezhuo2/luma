import { beforeEach, expect, it, vi } from "vitest";
import { createVaultNote, fetchRawNote, saveVaultNote, vaultErrorCode } from "@/hooks/useVault";
import { changeNote, findFolder, undoNoteChange } from "./noteFiles";

vi.mock("@/hooks/useVault", () => ({ createVaultNote: vi.fn(), fetchRawNote: vi.fn(), saveVaultNote: vi.fn(), fetchVaultNotes: vi.fn(), vaultErrorCode: vi.fn((e: { code?: string }) => e.code ?? null) }));

const raw = vi.mocked(fetchRawNote);
const save = vi.mocked(saveVaultNote);
const file = (content: string, mtime = 1) => ({ path: "a.md", content, mtime }) as never;

beforeEach(() => vi.clearAllMocks());

it("starts again on the newer text when the file changed meanwhile", async () => {
  raw.mockResolvedValueOnce(file("one", 1)).mockResolvedValueOnce(file("two", 2));
  save.mockRejectedValueOnce({ code: "conflict" }).mockResolvedValueOnce({} as never);
  expect(await changeNote("a.md", (t) => `${t}!`)).toEqual({ path: "a.md", before: "two", after: "two!" });
  expect(save).toHaveBeenLastCalledWith({ path: "a.md", content: "two!", expectedMtime: 2 });
});

it("creates a note that is not there", async () => {
  raw.mockRejectedValueOnce({ code: "not_found" });
  expect(await changeNote("a.md", (t) => t ?? "new")).toEqual({ path: "a.md", before: null, after: "new" });
  expect(createVaultNote).toHaveBeenCalledWith({ path: "a.md", content: "new", overwrite: false });
});

it("does not undo over a newer edit", async () => {
  raw.mockResolvedValue(file("edited since"));
  await expect(undoNoteChange({ path: "a.md", before: "old", after: "new" })).rejects.toThrow("edited since");
  expect(save).not.toHaveBeenCalled();
  raw.mockResolvedValue(file("new", 7));
  await undoNoteChange({ path: "a.md", before: "old", after: "new" });
  expect(save).toHaveBeenCalledWith({ path: "a.md", content: "old", expectedMtime: 7 });
  expect(vaultErrorCode).toBeDefined();
});

it("finds the folder nearest the top", () => {
  expect(findFolder(["a/b/Jobs/x.md", "career/jobs/y.md", "jobs.md"], "jobs", "Jobs")).toBe("career/jobs");
  expect(findFolder(["a.md"], "jobs", "Jobs")).toBe("Jobs");
});
