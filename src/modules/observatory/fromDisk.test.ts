import { beforeEach, describe, expect, it, vi } from "vitest";

const { files, NativeVaultError, toast } = vi.hoisted(() => ({
  files: new Map<string, string>(),
  NativeVaultError: class extends Error {
    constructor(message: string, readonly code: string) {
      super(message);
    }
  },
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}));
const put = (path: string, text: string) => {
  if (files.has(path)) throw new NativeVaultError(path, "conflict");
  files.set(path, text);
  return { path, mtime: 1 };
};
const move = vi.fn(async (from: string, to: string) => {
  put(to, files.get(from)!);
  files.delete(from);
  return { path: to };
});
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/native/vaultNative", async (orig) => ({
  ...(await orig<object>()),
  importVaultFile: async (source: string, to: string) => put(to, source),
  readVaultBinary: async () => new ArrayBuffer(4),
  moveVaultPath: (from: string, to: string) => move(from, to),
  trashVaultPath: async (path: string) => {
    files.delete(path);
    return { path };
  },
  listNotesNative: async () => {
    const { parseFrontmatter } = await orig<{ parseFrontmatter: (raw: string) => { data: Record<string, unknown> } }>();
    return [...files].filter(([p]) => p.endsWith(".md")).map(([path, raw]) => ({ path, frontmatter: parseFrontmatter(raw).data }));
  },
}));
vi.mock("@/hooks/useVault", () => ({
  createVaultNote: async ({ path, content }: { path: string; content: string }) => put(path, content),
  saveVaultNote: async ({ path, content }: { path: string; content: string }) => files.set(path, content),
  fetchRawNote: async (path: string) => ({ path, content: files.get(path)!, mtime: 1 }),
  useVaultNotes: () => ({ data: undefined }),
  vaultErrorCode: (err: unknown) => (err instanceof NativeVaultError ? err.code : null),
}));
vi.mock("./resources/pdf", () => ({ readPdf: async () => ({ title: "Lecture seven", pages: [], outline: [] }) }));
vi.mock("./resources/detect", () => ({ detectType: () => ({ type: "slides" }) }));

const { fileFromDisk, listTopics } = await import("./fromDisk");

const pdfs = () => [...files.keys()].filter((p) => p.endsWith(".pdf"));

beforeEach(() => {
  files.clear();
  vi.clearAllMocks();
  files.set("Observatory/ECE150/_course.md", "---\ncode: ECE150\nname: Programming\n---\n");
  files.set("Observatory/MATH117/_course.md", "---\ncode: MATH117\nname: Calculus\narchived: true\n---\n");
});

describe("a PDF from Luna Files", () => {
  it("lists the topics that are in use", async () => {
    expect(await listTopics()).toEqual([{ id: "ECE150", name: "ECE150 Programming" }]);
  });

  it("is copied under the topic, once, and Undo takes it back", async () => {
    await fileFromDisk("C:\\Downloads\\Lecture 7.pdf", "ECE150");
    expect(pdfs()).toEqual(["Observatory/ECE150/resources/lectures/lecture-7.pdf"]);
    expect(files.get("Observatory/ECE150/resources/lectures/lecture-7.md")).toContain("Lecture seven");
    await expect(fileFromDisk("C:\\Other\\Lecture 7.pdf", "ECE150")).rejects.toThrow("already filed");
    toast.mock.calls[0][1].action.onClick();
    await vi.waitFor(() => expect(pdfs()).toEqual([]));
  });

  it("leaves nothing behind when it can't be filed", async () => {
    await expect(fileFromDisk("C:\\a.pdf", "GONE")).rejects.toThrow("not there");
    move.mockRejectedValueOnce(new Error("disk full"));
    await expect(fileFromDisk("C:\\a.pdf", "ECE150")).rejects.toThrow("disk full");
    expect(pdfs()).toEqual([]);
  });
});
