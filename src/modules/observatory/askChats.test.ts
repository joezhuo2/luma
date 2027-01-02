import { beforeEach, describe, expect, it, vi } from "vitest";
import { NativeVaultError, parseFrontmatter } from "@/lib/native/vaultNative";

const vault = vi.hoisted(() => ({ files: new Map<string, { content: string; mtime: number }>(), available: true, clock: 1 }));

vi.mock("@/hooks/useVault", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useVault")>()),
  fetchRawNote: async (path: string) => {
    const f = vault.files.get(path);
    if (!f) throw new NativeVaultError("missing", "not_found");
    return { path, ...f };
  },
  saveVaultNote: async ({ path, content }: { path: string; content: string }) => void vault.files.set(path, { content, mtime: ++vault.clock }),
  createVaultNote: async ({ path, content }: { path: string; content: string }) => void vault.files.set(path, { content, mtime: ++vault.clock }),
}));
vi.mock("@/lib/native/vaultNative", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/native/vaultNative")>();
  return {
    ...real,
    getVaultStatus: async () => ({ available: vault.available }),
    listNotesNative: async () =>
      [...vault.files].map(([path, f]) => {
        const { data, content } = real.parseFrontmatter(f.content);
        return { path, title: path, frontmatter: data, content };
      }),
    trashVaultPath: async (path: string) => {
      vault.files.set(`.trash/${path}`, vault.files.get(path)!);
      vault.files.delete(path);
      return { path: `.trash/${path}` };
    },
    restoreVaultPath: async (from: string, to: string) => {
      vault.files.set(to, vault.files.get(from)!);
      vault.files.delete(from);
      return { path: to };
    },
  };
});

const { ALL_TOPICS, chatTitle, deleteChat, isOnSite, listChats, loadChat, newChat, parseChat, renameChatScope, saveChat, serializeChat, SIGNAL_CHATS } = await import("./askChats");
const { setObservatoryChatStore } = await import("./settings");

const KEY = "luna-observatory-ask-chats";
const pdf = "Observatory/MATH117/resources/textbooks/book.pdf";
const chatOf = (scope = "MATH117", ask = "What is a limit?") => ({
  ...newChat(scope, { provider: "claude" as const, model: "claude-opus-5-6", effort: "high" as const }),
  title: ask,
  turns: [
    { role: "user" as const, text: ask },
    { role: "assistant" as const, text: "100% `close` to it {{r1:3}} %%", sources: [{ key: "r1:3", label: "Book, p. 3", code: scope, pdf, page: 3 }] },
  ],
  side: [{ role: "user" as const, text: "> close\n\nHow close?" }],
  files: [pdf],
  usage: { input: 900, output: 120 },
  context: 1020,
});

beforeEach(() => {
  localStorage.clear();
  vault.files.clear();
  vault.available = true;
  setObservatoryChatStore("auto");
});

describe("ask chats", () => {
  it("round-trips a chat through its note and keeps the transcript readable", () => {
    const chat = chatOf();
    const raw = serializeChat(chat);
    expect(parseChat(raw)).toEqual(chat);
    expect(parseChat(raw.replace(/\n/g, "\r\n"))).toEqual(chat);
    expect(raw).toContain("## You\n\nWhat is a limit?");
    expect(raw).toContain("- [1] Book, p. 3");
    expect(parseFrontmatter(raw).data).toMatchObject({ type: "observatory-chat", title: "What is a limit?", pinned: false });
    expect(parseChat("# just a note")).toBeNull();
  });

  it("lists each chat of The Signal on its own site, and older ones where they belong", async () => {
    const turns = [{ role: "user" as const, text: "Hi" }, { role: "assistant" as const, text: "Hello", steps: [{ kind: "thought" as const, text: "Greet" }] }];
    const ids = new Map<string, string>();
    for (const site of ["x", "linkedin", "instagram", undefined] as const) {
      const chat = { ...newChat(SIGNAL_CHATS), title: site ?? "old", turns, ...(site && { site }) };
      ids.set(chat.id, site ?? "old");
      expect(parseChat(serializeChat(chat))).toMatchObject({ turns, ...(site && { site }) });
      await saveChat("Signal", chat);
    }
    const heads = await listChats("Signal", SIGNAL_CHATS);
    const on = (site: "x" | "linkedin" | "instagram") => heads.filter((h) => isOnSite(h, site)).map((h) => ids.get(h.id)).sort();
    expect([on("x"), on("linkedin"), on("instagram")]).toEqual([["old", "x"], ["linkedin", "old"], ["instagram"]]);
  });

  it("titles a chat from its first question without the quote", () => {
    expect(chatTitle([{ role: "user", text: "> some text\n\nWhy  is\nthat?" }])).toBe("Why is that?");
    expect(chatTitle([{ role: "user", text: "x".repeat(100) }])).toHaveLength(60);
  });

  it("saves to the vault when one is connected and reopens it", async () => {
    const chat = chatOf();
    await saveChat("Observatory", chat);
    const [path] = [...vault.files.keys()];
    expect(path).toMatch(/^Observatory\/MATH117\/chats\/\d{4}-\d\d-\d\d-what-is-a-limit-[a-z0-9]+\.md$/);
    expect(localStorage.getItem(KEY)).toBeNull();
    const [head] = await listChats("Observatory", "MATH117");
    expect(head).toMatchObject({ id: chat.id, title: "What is a limit?", path });
    expect(head!.text).toContain("close");
    expect(await listChats("Observatory", ALL_TOPICS)).toEqual([]);
    expect(await loadChat("Observatory", "MATH117", head!)).toEqual({ ...chat, path });

    await saveChat("Observatory", { ...chat, title: "Limits", pinned: true });
    expect([...vault.files.keys()]).toEqual([path]);
    expect((await listChats("Observatory", "MATH117"))[0]).toMatchObject({ title: "Limits", pinned: true });
  });

  it("saves to app storage without a vault or when that is the setting, and leaves saved chats where they are", async () => {
    vault.available = false;
    const first = chatOf();
    await saveChat("Observatory", first);
    vault.available = true;
    setObservatoryChatStore("app");
    const second = chatOf("MATH117", "Second?");
    await saveChat("Observatory", second);
    setObservatoryChatStore("vault");
    await saveChat("Observatory", { ...first, pinned: true });
    expect(vault.files.size).toBe(0);
    const heads = await listChats("Observatory", "MATH117");
    expect(heads.map((h) => h.id)).toEqual([first.id, second.id]);
    expect(await loadChat("Observatory", "MATH117", heads[1]!)).toEqual(second);
  });

  it("deletes with undo, and a late save does not bring the chat back", async () => {
    const chat = chatOf();
    await saveChat("Observatory", chat);
    const [head] = await listChats("Observatory", "MATH117");
    const undo = await deleteChat(head!);
    await saveChat("Observatory", chat);
    expect(await listChats("Observatory", "MATH117")).toEqual([]);
    await undo();
    expect((await listChats("Observatory", "MATH117")).map((h) => h.id)).toEqual([chat.id]);
  });

  it("keeps a chat's files and links working after its topic is renamed", async () => {
    setObservatoryChatStore("app");
    await saveChat("Observatory", chatOf());
    renameChatScope("Observatory", "MATH117", "Calculus");
    expect(await listChats("Observatory", "MATH117")).toEqual([]);
    const [head] = await listChats("Observatory", "Calculus");
    const chat = await loadChat("Observatory", "Calculus", head!);
    const now = "Observatory/Calculus/resources/textbooks/book.pdf";
    expect(chat!.files).toEqual([now]);
    expect(chat!.turns[1]!.sources![0]).toMatchObject({ code: "Calculus", pdf: now });
  });
});
