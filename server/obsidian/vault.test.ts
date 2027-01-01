import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  appendToNote,
  cachedNotePaths,
  listNotes,
  readNote,
  readRawNote,
  saveNote,
  createNote,
  resolveVaultPath,
} from "./vault";
import {
  VaultError,
  assertQuickAddTags,
  deriveTitle,
  hasTrailingDayHeading,
  mergeTags,
  normalizeTags,
  searchNotes,
  upsertFrontmatterTags,
} from "../../src/lib/obsidian/vaultCore";

let vault: string;

beforeEach(async () => {
  vault = await fs.mkdtemp(path.join(os.tmpdir(), "crystal-vault-"));
});

afterEach(async () => {
  await fs.rm(vault, { recursive: true, force: true });
});

async function write(rel: string, content: string) {
  const abs = path.join(vault, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content, { encoding: "utf-8" });
}

describe("resolveVaultPath", () => {
  it("accepts nested relative paths and adds the .md extension", () => {
    expect(resolveVaultPath(vault, "Projects/Anamnesis")).toBe(
      path.join(vault, "Projects", "Anamnesis.md"),
    );
  });

  it("rejects posix traversal", () => {
    expect(() => resolveVaultPath(vault, "../escaped.md")).toThrow(VaultError);
    expect(() => resolveVaultPath(vault, "a/../../escaped.md")).toThrow(VaultError);
  });

  it("rejects windows traversal", () => {
    expect(() => resolveVaultPath(vault, "..\\..\\escaped.md")).toThrow(VaultError);
  });

  it("rejects absolute paths", () => {
    expect(() => resolveVaultPath(vault, "/etc/passwd")).toThrow(VaultError);
    expect(() => resolveVaultPath(vault, "C:/Windows/Temp/x.md")).toThrow(VaultError);
  });

  it("rejects empty input", () => {
    expect(() => resolveVaultPath(vault, "   ")).toThrow(VaultError);
  });
});

describe("normalizeTags", () => {
  it("handles a list", () => {
    expect(normalizeTags(["project", "planned"])).toEqual(["project", "planned"]);
  });

  it("handles a bare string and strips the hash", () => {
    expect(normalizeTags("#inbox")).toEqual(["inbox"]);
    expect(normalizeTags("a, b")).toEqual(["a", "b"]);
  });

  it("handles missing tags", () => {
    expect(normalizeTags(undefined)).toEqual([]);
    expect(normalizeTags(null)).toEqual([]);
  });

  it("deduplicates", () => {
    expect(normalizeTags(["a", "a", "b"])).toEqual(["a", "b"]);
  });
});

describe("deriveTitle", () => {
  it("prefers frontmatter", () => {
    expect(deriveTitle({ title: "From Matter" }, "# Heading", "file.md")).toBe(
      "From Matter",
    );
  });

  it("falls back to the first h1", () => {
    expect(deriveTitle({}, "\n# Heading\n", "file.md")).toBe("Heading");
  });

  it("falls back to the basename", () => {
    expect(deriveTitle({}, "no headings", "Notes/About Me.md")).toBe("About Me");
  });
});

describe("listNotes", () => {
  it("reads frontmatter and skips vault internals", async () => {
    await write("Luna.md", "---\ntags: [project, planned]\ngithub: https://x\n---\n\n# Luna\n\nA dashboard.\n");
    await write(".obsidian/workspace.md", "should be ignored");
    await write("nested/Deep.md", "# Deep\n");

    const notes = await listNotes(vault);
    const paths = notes.map((n) => n.path).sort();

    expect(paths).toEqual(["Luna.md", "nested/Deep.md"]);

    const crystal = notes.find((n) => n.path === "Luna.md")!;
    expect(crystal.title).toBe("Luna");
    expect(crystal.tags).toEqual(["project", "planned"]);
    expect(crystal.frontmatter).toEqual({ github: "https://x" });
    expect(crystal.excerpt).toContain("A dashboard.");
    expect(crystal.date).not.toBeNull();
  });

  it("uses forward slashes for nested paths", async () => {
    await write("a/b/c.md", "# C\n");
    const notes = await listNotes(vault);
    expect(notes[0].path).toBe("a/b/c.md");
  });

  it("evicts deleted and renamed notes from the cache", async () => {
    await write("Keep.md", "# Keep\n");
    await write("Gone.md", "# Gone\n");
    await write("Old.md", "# Old\n");
    await listNotes(vault);
    expect(cachedNotePaths(vault).sort()).toEqual(["Gone.md", "Keep.md", "Old.md"]);

    await fs.rm(path.join(vault, "Gone.md"));
    await fs.rename(path.join(vault, "Old.md"), path.join(vault, "New.md"));
    await listNotes(vault);

    expect(cachedNotePaths(vault).sort()).toEqual(["Keep.md", "New.md"]);
  });

  it("evicts a note that readNote finds missing", async () => {
    await write("Brief.md", "# Brief\n");
    await readNote(vault, "Brief.md");
    expect(cachedNotePaths(vault)).toEqual(["Brief.md"]);

    await fs.rm(path.join(vault, "Brief.md"));
    await expect(readNote(vault, "Brief.md")).rejects.toThrow(VaultError);
    expect(cachedNotePaths(vault)).toEqual([]);
  });
});

describe("searchNotes", () => {
  it("ranks a title match above a body match and returns context", async () => {
    await write("Anamnesis.md", "# Anamnesis\n\nA wave-based action roguelite in Unity.\n");
    await write("Other.md", "# Other\n\nMentions Anamnesis in passing.\n");

    const notes = await listNotes(vault);

    const byTitle = searchNotes(notes, "anamnesis");
    expect(byTitle[0].path).toBe("Anamnesis.md");

    const byBody = searchNotes(notes, "roguelite");
    expect(byBody).toHaveLength(1);
    expect(byBody[0].path).toBe("Anamnesis.md");
    expect(byBody[0].matchContext).toContain("roguelite");
  });

  it("returns nothing for an empty query", async () => {
    await write("A.md", "# A\n");
    expect(searchNotes(await listNotes(vault), "  ")).toEqual([]);
  });
});

describe("hasTrailingDayHeading", () => {
  it("matches only the last heading", () => {
    const content = "## 2026-09-04\n\n- old\n\n## 2026-09-05\n\n- new\n";
    expect(hasTrailingDayHeading(content, "2026-09-05")).toBe(true);
    expect(hasTrailingDayHeading(content, "2026-09-04")).toBe(false);
    expect(hasTrailingDayHeading("no headings", "2026-09-05")).toBe(false);
  });
});

describe("assertQuickAddTags", () => {
  it("accepts a list, a string, and hashes", () => {
    expect(assertQuickAddTags(["idea", "#work"])).toEqual(["idea", "work"]);
    expect(assertQuickAddTags("idea, work")).toEqual(["idea", "work"]);
    expect(assertQuickAddTags(undefined)).toEqual([]);
  });

  it("folds case-insensitive duplicates", () => {
    expect(assertQuickAddTags(["Idea", "idea"])).toEqual(["Idea"]);
  });

  it("hyphenates inner whitespace instead of rejecting", () => {
    expect(assertQuickAddTags(["quick note"])).toEqual(["quick-note"]);
  });

  it("keeps nested and unicode tags", () => {
    expect(assertQuickAddTags(["work/deep", "读书"])).toEqual(["work/deep", "读书"]);
  });

  it("rejects bad shapes, bad characters, and overlong lists", () => {
    expect(() => assertQuickAddTags(42)).toThrow(VaultError);
    expect(() => assertQuickAddTags(["a!b"])).toThrow(VaultError);
    expect(() => assertQuickAddTags(["x".repeat(61)])).toThrow(VaultError);
    expect(() => assertQuickAddTags(Array.from({ length: 13 }, (_, i) => `t${i}`))).toThrow(
      VaultError,
    );
  });
});

describe("mergeTags", () => {
  it("keeps the casing already on the note", () => {
    expect(mergeTags(["Work"], ["work", "idea"])).toEqual(["Work", "idea"]);
  });
});

describe("upsertFrontmatterTags", () => {
  it("adds a frontmatter block when the note has none", () => {
    const out = upsertFrontmatterTags(`# Notes\n\nbody\n`, ["idea"]);

    expect(out.content).toBe(`---\ntags: [idea]\n---\n\n# Notes\n\nbody\n`);
    expect(out.added).toEqual(["idea"]);
  });

  it("merges into an inline list and leaves other keys alone", () => {
    const raw = `---\ntitle: Inbox\ntags: [inbox, work]\ncreated: 2026-09-05\n---\n\nbody\n`;
    const out = upsertFrontmatterTags(raw, ["idea", "INBOX"]);

    expect(out.tags).toEqual(["inbox", "work", "idea"]);
    expect(out.added).toEqual(["idea"]);
    expect(out.content).toBe(
      `---\ntitle: Inbox\ntags: [inbox, work, idea]\ncreated: 2026-09-05\n---\n\nbody\n`,
    );
  });

  it("preserves the block list style", () => {
    const raw = `---\ntags:\n  - inbox\nstatus: open\n---\n\nbody\n`;
    const out = upsertFrontmatterTags(raw, ["idea"]);

    expect(out.content).toContain(`tags:\n  - inbox\n  - idea\nstatus: open`);
    expect(out.tags).toEqual(["inbox", "idea"]);
  });

  it("appends a tags key when the frontmatter has none", () => {
    const out = upsertFrontmatterTags(`---\ntitle: Inbox\n---\n\nbody\n`, ["idea"]);

    expect(out.content).toContain(`title: Inbox\ntags: [idea]\n---`);
  });

  it("is a no-op when every tag is already present", () => {
    const raw = `---\ntags: [inbox]\n---\n\nbody\n`;
    const out = upsertFrontmatterTags(raw, ["Inbox"]);

    expect(out.content).toBe(raw);
    expect(out.added).toEqual([]);
    expect(out.tags).toEqual(["inbox"]);
  });

  it("reports existing tags when nothing is being added", () => {
    const out = upsertFrontmatterTags(`---\ntags: [inbox, work]\n---\n\nbody\n`, []);

    expect(out.tags).toEqual(["inbox", "work"]);
    expect(out.added).toEqual([]);
  });

  it("handles CRLF frontmatter", () => {
    const out = upsertFrontmatterTags(`---\r\ntags: [inbox]\r\n---\r\n\r\nbody\r\n`, ["idea"]);

    expect(out.content).toContain(`tags: [inbox, idea]`);
    expect(out.content).toContain(`body`);
  });
});

describe("appendToNote", () => {
  it("creates a missing file with seed frontmatter", async () => {
    const result = await appendToNote(vault, "Inbox.md", "first capture");

    expect(result.created).toBe(true);
    expect(result.path).toBe("Inbox.md");

    const raw = await fs.readFile(path.join(vault, "Inbox.md"), { encoding: "utf-8" });
    expect(raw).toContain("tags: [inbox]");
    expect(raw).toContain("# Inbox");
    expect(raw).toContain("first capture");
  });

  it("reuses the existing day heading on a second append", async () => {
    const now = new Date("2026-09-05T10:00:00");
    await appendToNote(vault, "Inbox.md", "one", { now });
    await appendToNote(vault, "Inbox.md", "two", { now: new Date("2026-09-05T14:30:00") });

    const raw = await fs.readFile(path.join(vault, "Inbox.md"), { encoding: "utf-8" });
    const headings = raw.match(/^## 2026-09-05$/gm) ?? [];

    expect(headings).toHaveLength(1);
    expect(raw).toContain("one");
    expect(raw).toContain("two");
  });

  it("starts a new heading on a later day", async () => {
    await appendToNote(vault, "Inbox.md", "one", { now: new Date("2026-09-05T10:00:00") });
    await appendToNote(vault, "Inbox.md", "two", { now: new Date("2026-09-06T10:00:00") });

    const raw = await fs.readFile(path.join(vault, "Inbox.md"), { encoding: "utf-8" });
    expect(raw).toContain("## 2026-09-05");
    expect(raw).toContain("## 2026-09-06");
  });

  it("creates parent directories", async () => {
    const result = await appendToNote(vault, "Inbox/scratch.md", "nested");
    expect(result.path).toBe("Inbox/scratch.md");
    expect(result.created).toBe(true);

    const note = await readNote(vault, "Inbox/scratch.md");
    expect(note.content).toContain("nested");
  });

  it("round-trips non-ascii text", async () => {
    await appendToNote(vault, "Inbox.md", "cafe latte 커피 🚀 — em dash");

    const raw = await fs.readFile(path.join(vault, "Inbox.md"), { encoding: "utf-8" });
    expect(raw).toContain("커피 🚀 — em dash");
  });

  it("rejects empty and oversized text", async () => {
    await expect(appendToNote(vault, "Inbox.md", "   ")).rejects.toThrow(VaultError);
    await expect(
      appendToNote(vault, "Inbox.md", "x".repeat(10_001)),
    ).rejects.toThrow(VaultError);
  });

  it("refuses to write outside the vault", async () => {
    await expect(
      appendToNote(vault, "../escaped.md", "nope"),
    ).rejects.toThrow(VaultError);

    await expect(fs.access(path.join(vault, "..", "escaped.md"))).rejects.toThrow();
  });

  it("seeds a new note with the supplied tags", async () => {
    const result = await appendToNote(vault, "Ideas.md", "spark", {
      tags: ["idea", "#work"],
    });

    expect(result.tags).toEqual(["idea", "work"]);
    expect(result.tagsAdded).toEqual(["idea", "work"]);

    const raw = await fs.readFile(path.join(vault, "Ideas.md"), { encoding: "utf-8" });
    expect(raw).toContain("tags: [idea, work]");
    expect(raw).not.toContain("[inbox]");
  });

  it("merges tags into an existing note and reports only the new ones", async () => {
    await appendToNote(vault, "Inbox.md", "one", { tags: ["idea"] });
    const result = await appendToNote(vault, "Inbox.md", "two", {
      tags: ["Idea", "work"],
    });

    expect(result.created).toBe(false);
    expect(result.tags).toEqual(["idea", "work"]);
    expect(result.tagsAdded).toEqual(["work"]);

    const note = await readNote(vault, "Inbox.md");
    expect(note.tags).toEqual(["idea", "work"]);
    expect(note.content).toContain("one");
    expect(note.content).toContain("two");
  });

  it("reports the note tags when the capture adds none", async () => {
    await appendToNote(vault, "Inbox.md", "one", { tags: ["idea"] });
    const result = await appendToNote(vault, "Inbox.md", "two");

    expect(result.tags).toEqual(["idea"]);
    expect(result.tagsAdded).toEqual([]);
  });

  it("tags a note that had no frontmatter", async () => {
    await write("Plain.md", `# Plain\n\nexisting body\n`);
    const result = await appendToNote(vault, "Plain.md", "capture", { tags: ["idea"] });

    expect(result.tags).toEqual(["idea"]);

    const note = await readNote(vault, "Plain.md");
    expect(note.tags).toEqual(["idea"]);
    expect(note.content).toContain("existing body");
    expect(note.content).toContain("capture");
  });

  it("rejects invalid tags without writing anything", async () => {
    await expect(
      appendToNote(vault, "Bad.md", "text", { tags: ["a!b"] }),
    ).rejects.toThrow(VaultError);

    await expect(fs.access(path.join(vault, "Bad.md"))).rejects.toThrow();
  });
});

describe("notes that are not UTF-8", () => {
  it("are left unchanged by quick add and save", async () => {
    const abs = path.join(vault, "Old.md");
    const bytes = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);
    await fs.writeFile(abs, bytes);
    await expect(appendToNote(vault, "Old.md", "more")).rejects.toThrow(/not saved as UTF-8/);
    const { mtimeMs } = await fs.stat(abs);
    await expect(saveNote(vault, "Old.md", "new", mtimeMs)).rejects.toThrow(/not saved as UTF-8/);
    expect(await fs.readFile(abs)).toEqual(bytes);
  });
});

describe("saveNote", () => {
  it("replaces the whole file, frontmatter included, when the mtime matches", async () => {
    await write("Note.md", "---\ntags: [a]\n---\nold body\n");
    const raw = await readRawNote(vault, "Note.md");
    expect(raw.content).toBe("---\ntags: [a]\n---\nold body\n");

    const saved = await saveNote(vault, "Note.md", "---\ntags: [b]\n---\nnew body\n", raw.mtime);
    expect(saved.path).toBe("Note.md");
    expect(await fs.readFile(path.join(vault, "Note.md"), "utf-8")).toBe("---\ntags: [b]\n---\nnew body\n");
    expect((await readNote(vault, "Note.md")).tags).toEqual(["b"]);
  });

  it("refuses with 409 when the file changed since it was read", async () => {
    await write("Note.md", "one\n");
    const raw = await readRawNote(vault, "Note.md");
    await write("Note.md", "edited in Obsidian\n");
    await fs.utimes(path.join(vault, "Note.md"), new Date(), new Date(raw.mtime + 5000));

    await expect(saveNote(vault, "Note.md", "mine\n", raw.mtime)).rejects.toMatchObject({ status: 409 });
    expect(await fs.readFile(path.join(vault, "Note.md"), "utf-8")).toBe("edited in Obsidian\n");
  });

  it("refuses a missing note, a bad mtime and paths outside the vault", async () => {
    await expect(saveNote(vault, "Gone.md", "x", 1)).rejects.toMatchObject({ status: 404 });
    await write("Note.md", "x");
    await expect(saveNote(vault, "Note.md", "y", "1" as unknown as number)).rejects.toThrow(VaultError);
    await expect(saveNote(vault, "../escape.md", "y", 1)).rejects.toThrow(VaultError);
  });

  it("leaves no temp file behind", async () => {
    await write("Note.md", "x");
    const raw = await readRawNote(vault, "Note.md");
    await saveNote(vault, "Note.md", "y", raw.mtime);
    expect(await fs.readdir(vault)).toEqual(["Note.md"]);
  });
});

describe("createNote", () => {
  it("creates a note and its folders", async () => {
    const res = await createNote(vault, "Reviews/Weekly/2026-W40.md", "# Review\n", false);
    expect(res).toMatchObject({ path: "Reviews/Weekly/2026-W40.md", created: true });
    expect(await fs.readFile(path.join(vault, "Reviews/Weekly/2026-W40.md"), "utf-8")).toBe("# Review\n");
  });

  it("refuses with 409 when the note exists, unless told to overwrite", async () => {
    await write("Reviews/Monthly/2026-10.md", "mine\n");
    await expect(createNote(vault, "Reviews/Monthly/2026-10.md", "new\n", false)).rejects.toMatchObject({ status: 409 });
    expect(await fs.readFile(path.join(vault, "Reviews/Monthly/2026-10.md"), "utf-8")).toBe("mine\n");

    const res = await createNote(vault, "Reviews/Monthly/2026-10.md", "new\n", true);
    expect(res.created).toBe(false);
    expect(await fs.readFile(path.join(vault, "Reviews/Monthly/2026-10.md"), "utf-8")).toBe("new\n");
  });

  it("refuses paths outside the vault and non-markdown files", async () => {
    await expect(createNote(vault, "../escape.md", "x", false)).rejects.toThrow(VaultError);
    await expect(createNote(vault, "script.js", "x", false)).rejects.toThrow(VaultError);
  });
});
