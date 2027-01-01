import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NativeVaultError,
  VAULT_CHANGED_EVENT,
  clearNativeVaultCache,
  listNotesNative,
  moveVaultPath,
  restoreVaultPath,
  revealVaultPath,
  trashVaultPath,
  onVaultChanged,
  parseFrontmatter,
  quickAddNative,
  readNoteNative,
  writeVaultBinary,
} from "./vaultNative";

const { invoke, listen, handlers, files, fakeBackend } = vi.hoisted(() => {
  /** In-memory stand-in for src-tauri/src/vault.rs. */
  const files = new Map<string, { content: string; mtime: number }>();
  const handlers = new Map<string, (e: { payload: unknown }) => void>();

  const fakeBackend = async (cmd: string, args: Record<string, unknown> = {}) => {
    const path = args.path as string;
    switch (cmd) {
      case "list_vault":
        return [...files.entries()].map(([p, f]) => ({
          path: p,
          mtime: f.mtime,
          size: f.content.length,
        }));
      case "read_vault_file": {
        const file = files.get(path);
        if (!file) throw { code: "not_found", message: `Note not found: ${path}` };
        return { path, ...file, size: file.content.length };
      }
      case "write_vault_file": {
        const current = files.get(path);
        const expected = args.expectedMtime as number | null;
        if (expected !== null && current?.mtime !== expected) {
          throw { code: "conflict", message: `${path} changed on disk. Try again.` };
        }
        const content = args.content as string;
        const mtime = (current?.mtime ?? 0) + 1;
        files.set(path, { content, mtime });
        return { path, mtime, size: content.length, created: !current };
      }
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  };

  return {
    files,
    handlers,
    fakeBackend,
    invoke: vi.fn(fakeBackend),
    listen: vi.fn((name: string, cb: (e: { payload: unknown }) => void) => {
      handlers.set(name, cb);
      return Promise.resolve(() => {
        handlers.delete(name);
      });
    }),
  };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));

const NOW = new Date(2026, 8, 13, 9, 5);

const readCalls = () => invoke.mock.calls.filter(([cmd]) => cmd === "read_vault_file");

afterEach(() => {
  files.clear();
  handlers.clear();
  invoke.mockReset();
  invoke.mockImplementation(fakeBackend);
  clearNativeVaultCache();
});

describe("parseFrontmatter", () => {
  it("parses YAML, including dates, and strips a BOM", () => {
    const { data, content } = parseFrontmatter(
      "﻿---\ntags: [a, b]\ndate: 2026-09-13\n---\n# Body\n",
    );
    expect(data.tags).toEqual(["a", "b"]);
    expect(data.date).toBeInstanceOf(Date);
    expect(content).toBe("# Body\n");
  });

  it("handles no, empty, and invalid frontmatter without throwing", () => {
    expect(parseFrontmatter("# Just body")).toEqual({ data: {}, content: "# Just body" });
    expect(parseFrontmatter("---\n---\nbody")).toEqual({ data: {}, content: "body" });
    expect(parseFrontmatter("---\n: : [\n---\nbody")).toEqual({ data: {}, content: "body" });
  });
});

describe("listNotesNative", () => {
  it("parses notes newest first and only re-reads changed files", async () => {
    files.set("Old.md", { content: "---\ndate: 2026-01-01\n---\n# Old\n", mtime: 1 });
    files.set("New.md", { content: "---\ndate: 2026-09-01\n---\n# New\n", mtime: 1 });

    expect((await listNotesNative()).map((n) => n.title)).toEqual(["New", "Old"]);
    expect(readCalls()).toHaveLength(2);

    invoke.mockClear();
    files.set("Old.md", { content: "---\ndate: 2026-01-01\n---\n# Old, edited\n", mtime: 2 });
    expect((await listNotesNative()).map((n) => n.title)).toEqual(["New", "Old, edited"]);
    expect(readCalls()).toEqual([["read_vault_file", { path: "Old.md" }]]);
  });

  it("skips a note deleted between listing and reading", async () => {
    invoke.mockImplementationOnce(async () => [{ path: "Gone.md", mtime: 1, size: 6 }]);
    expect(await listNotesNative()).toEqual([]);
  });

  it.each(["io", "permission_denied"])("skips a note that fails with %s and keeps the rest", async (code) => {
    files.set("Good.md", { content: "# Good\n", mtime: 1 });
    files.set("Locked.md", { content: "# Locked\n", mtime: 1 });
    invoke.mockImplementation(async (cmd, args) => {
      if (cmd === "read_vault_file" && args?.path === "Locked.md") throw { code, message: "no" };
      return fakeBackend(cmd, args);
    });
    expect((await listNotesNative()).map((n) => n.title)).toEqual(["Good"]);
    invoke.mockImplementation(fakeBackend);
    expect((await listNotesNative()).map((n) => n.title).sort()).toEqual(["Good", "Locked"]);
  });

  it("still fails when the vault folder is gone", async () => {
    files.set("Good.md", { content: "# Good\n", mtime: 1 });
    invoke.mockImplementation(async (cmd, args) => {
      if (cmd === "read_vault_file") throw { code: "missing", message: "gone" };
      return fakeBackend(cmd, args);
    });
    await expect(listNotesNative()).rejects.toMatchObject({ code: "missing" });
    invoke.mockImplementation(fakeBackend);
  });
});

describe("readNoteNative", () => {
  it("rejects with a typed not_found error once the note is deleted", async () => {
    const err = await readNoteNative("Missing").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NativeVaultError);
    expect((err as NativeVaultError).code).toBe("not_found");
    expect(invoke).toHaveBeenCalledWith("read_vault_file", { path: "Missing.md" });
  });
});

describe("quickAddNative", () => {
  it("creates Inbox.md by default", async () => {
    const result = await quickAddNative({ text: "hello" }, NOW);
    expect(result).toMatchObject({ ok: true, path: "Inbox.md", created: true, tags: ["inbox"] });
    expect(files.get("Inbox.md")?.content).toContain("- **09:05** hello\n");
  });

  it("redoes the append on top of an edit saved between read and write", async () => {
    files.set("Log.md", { content: "# Log\n", mtime: 5 });

    let raced = false;
    invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "write_vault_file" && !raced) {
        raced = true;
        files.set("Log.md", { content: "# Log\nedited in Obsidian\n", mtime: 6 });
      }
      return fakeBackend(cmd, args);
    });

    const result = await quickAddNative({ text: "captured", notePath: "Log" }, NOW);
    expect(result.created).toBe(false);
    expect(files.get("Log.md")?.content).toBe(
      "# Log\nedited in Obsidian\n\n## 2026-09-13\n\n- **09:05** captured\n",
    );
  });

  it("surfaces permission errors without retrying", async () => {
    invoke.mockImplementation(async () => {
      throw { code: "permission_denied", message: "Permission denied: Inbox.md" };
    });
    await expect(quickAddNative({ text: "x" }, NOW)).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});

describe("onVaultChanged", () => {
  it("forwards change events until unsubscribed", async () => {
    const listener = vi.fn();
    const unsubscribe = onVaultChanged(listener);
    await vi.waitFor(() => expect(handlers.has(VAULT_CHANGED_EVENT)).toBe(true));

    handlers.get(VAULT_CHANGED_EVENT)!({ payload: { paths: ["a.md"], rootMissing: false } });
    expect(listener).toHaveBeenCalledWith({ paths: ["a.md"], rootMissing: false });

    unsubscribe();
    expect(handlers.has(VAULT_CHANGED_EVENT)).toBe(false);
  });
});

describe("vault binary and moves", () => {
  it("sends base64 bytes and the overwrite flag", async () => {
    invoke.mockImplementationOnce((async () => ({ path: "a.pdf", mtime: 1 })) as never);
    await writeVaultBinary("a.pdf", new Uint8Array([0, 255, 128, 65]), true);
    expect(invoke).toHaveBeenCalledWith("write_vault_binary", { path: "a.pdf", data: "AP+AQQ==", overwrite: true });
  });

  it("sends from and to when moving", async () => {
    invoke.mockImplementationOnce((async () => ({ path: "b" })) as never);
    await expect(moveVaultPath("a", "b")).resolves.toEqual({ path: "b" });
    expect(invoke).toHaveBeenCalledWith("move_vault_path", { from: "a", to: "b" });
  });

  it("surfaces a conflict as NativeVaultError", async () => {
    invoke.mockRejectedValueOnce({ code: "conflict", message: "b already exists" });
    await expect(moveVaultPath("a", "b")).rejects.toMatchObject({ name: "NativeVaultError", code: "conflict" });
  });

  it("sends the trash and restore args", async () => {
    invoke.mockImplementationOnce((async () => ({ path: ".trash/a" })) as never);
    await expect(trashVaultPath("O/a")).resolves.toEqual({ path: ".trash/a" });
    expect(invoke).toHaveBeenCalledWith("trash_vault_path", { path: "O/a" });
    invoke.mockImplementationOnce((async () => ({ path: "O/a" })) as never);
    await expect(restoreVaultPath(".trash/a", "O/a")).resolves.toEqual({ path: "O/a" });
    expect(invoke).toHaveBeenCalledWith("restore_vault_path", { trashPath: ".trash/a", to: "O/a" });
    invoke.mockImplementationOnce((async () => undefined) as never);
    await revealVaultPath("O/ECE150");
    expect(invoke).toHaveBeenCalledWith("reveal_vault_path", { path: "O/ECE150" });
  });

  it("maps a restore conflict to NativeVaultError", async () => {
    invoke.mockRejectedValueOnce({ code: "conflict", message: "O/a already exists" });
    await expect(restoreVaultPath(".trash/a", "O/a")).rejects.toMatchObject({ name: "NativeVaultError", code: "conflict" });
  });
});
