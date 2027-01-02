import { beforeEach, expect, it, vi } from "vitest";
import type { ClaudeRunEvent, ClaudeRunInput } from "@/lib/ai/ai";
import type { AskChat } from "@/modules/observatory/askChats";
import { reelNote, EMPTY_REEL } from "./model";

const fake = vi.hoisted(() => ({ run: vi.fn(), saved: new Map<string, unknown>(), files: new Map<string, string>() }));
vi.mock("@/lib/ai/ai", async (original) => ({ ...(await original<typeof import("@/lib/ai/ai")>()), streamRun: fake.run }));
vi.mock("@/lib/native/platform", async (original) => ({ ...(await original<typeof import("@/lib/native/platform")>()), isDesktop: () => true }));
vi.mock("../routine", async (original) => ({ ...(await original<typeof import("../routine")>()), openChrome: async () => true, vaultFolder: async () => "C:\\vault" }));
vi.mock("../chatAi", async (original) => ({ ...(await original<typeof import("../chatAi")>()), recentWork: async () => "" }));
vi.mock("@/hooks/useVault", async (original) => ({ ...(await original<typeof import("@/hooks/useVault")>()), fetchVaultNotes: async () => [] }));
vi.mock("@/modules/observatory/askChats", async (original) => ({ ...(await original<typeof import("@/modules/observatory/askChats")>()), saveChat: async (_: string, chat: AskChat) => void fake.saved.set(chat.id, structuredClone(chat)) }));
vi.mock("@/lib/obsidian/noteFiles", async (original) => ({
  ...(await original<typeof import("@/lib/obsidian/noteFiles")>()),
  readNoteOrNull: async (path: string) => (fake.files.has(path) ? { content: fake.files.get(path), mtime: 1 } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => {
    const before = fake.files.get(path) ?? null;
    const after = change(before);
    fake.files.set(path, after);
    return { path, before, after };
  },
}));

import { signalChats } from "../chatStore";
import { lookSteps, makeSteps, todaySteps } from "./runs";
import { reelSettings } from "./settings";
import { reelFrom } from "./model";
import { OLD } from "../testFolders";

const job = { folders: OLD, onSaved: () => undefined, onRan: async () => undefined };
const IDEA = "Posts/reels/2026-12-30-halo.md";
const answer = (text: string, file?: string) => async (_: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => {
  if (file) onEvent({ type: "file", path: file });
  onEvent({ type: "done", text });
};
const runs = () => fake.run.mock.calls.map(([input]) => input as ClaudeRunInput);
const follow = async (text: string) => {
  signalChats.instagram.setDraft(text);
  await signalChats.instagram.send({ ...job, ai: null, guides: { x: [], linkedin: [] }, onApplied: async () => undefined });
};

beforeEach(() => {
  fake.run.mockReset();
  fake.files.clear();
  localStorage.clear();
  reelSettings._reset();
  reelSettings.set({ dir: "C:\\reels", name: "me", film: true });
  signalChats.instagram.start();
});

it("chooses in one session and films in another that never saw a web page", async () => {
  fake.run.mockImplementationOnce(async (input: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => {
    fake.files.set(IDEA, reelNote({ ...EMPTY_REEL, status: "idea", project: "halo", hook: "Don't blink" }, ""));
    await answer("Halo today.", IDEA)(input, onEvent);
  });
  fake.run.mockImplementationOnce(answer("Filmed it."));
  await signalChats.instagram.work(job, "Run today", todaySteps(OLD, async () => ({ problems: [] }), true));
  const [look, make] = runs();
  expect([look.mode, make.mode]).toEqual(["look", "make"]);
  expect([look.resume, make.resume]).toEqual([false, false]);
  expect(make.session).not.toBe(look.session);
  expect(make.text).toContain(IDEA);
  expect(make.reels).toBe("C:\\reels");
  const { chat } = signalChats.instagram.get();
  expect(chat).toMatchObject({ site: "instagram", mode: "make", session: make.session });
  expect(chat.turns[1]).toMatchObject({ text: "Halo today.\n\nFilmed it.", sources: [{ key: IDEA, code: "reel", label: "Reel idea for halo: Don't blink" }] });

  fake.run.mockImplementationOnce(answer("Louder now."));
  await follow("make the voice louder");
  expect(runs()[2]).toMatchObject({ mode: "make", session: make.session, resume: true });
  fake.run.mockImplementationOnce(answer("Two comments."));
  await follow("any new comments?");
  expect(runs()[3]).toMatchObject({ mode: "look", resume: false });
  expect(runs()[3].text).toContain(IDEA);
});

it("films nothing when today is skipped or it is not allowed", async () => {
  fake.run.mockImplementation(answer("Skip today."));
  await signalChats.instagram.work(job, "Run today", todaySteps(OLD, async () => null, true));
  expect(fake.run).toHaveBeenCalledTimes(1);
  expect(signalChats.instagram.get().chat.turns[1].text).toBe("Skip today.");
  reelSettings.set({ film: false });
  await follow("make 1 and 3");
  expect(runs()[1]).toMatchObject({ mode: "look" });
  expect(runs()[1].text).toContain("Let Claude film and render");
});

it("starts a chat of its own on the Instagram side, and gives a failed question back", async () => {
  fake.run.mockImplementationOnce(answer("Fine."));
  await signalChats.instagram.work(job, "Draft 5 reel ideas", lookSteps(OLD, () => "ideas"));
  const reels = signalChats.instagram.get().chat.id;
  fake.run.mockRejectedValueOnce(new Error("No Claude"));
  await follow("how did they do?");
  expect(signalChats.instagram.get()).toMatchObject({ draft: "how did they do?", chat: { id: reels } });
  expect(signalChats.instagram.get().chat.turns).toHaveLength(2);
  await signalChats.x.draft(job, "Draft 1 X post", "Drafting…", async () => [{ key: "Posts/a.md", code: "post", label: "X draft: a" }]);
  const { chat } = signalChats.x.get();
  expect(chat.site).toBe("x");
  expect(signalChats.instagram.get().chat.id).toBe(reels);
  expect(chat.turns).toMatchObject([{ text: "Draft 1 X post" }, { text: "1 draft is ready.", sources: [{ key: "Posts/a.md" }] }]);
});

it("makes the reel of the card that was pressed", async () => {
  fake.files.set(IDEA, reelNote({ ...EMPTY_REEL, status: "idea", hook: "A" }, ""));
  fake.run.mockImplementationOnce(answer("Done."));
  await signalChats.instagram.work(job, "Make this reel: A", makeSteps(OLD, reelFrom(IDEA, fake.files.get(IDEA)!)!));
  expect(runs()[0]).toMatchObject({ mode: "make" });
  expect(runs()[0].text).toContain(IDEA);
  expect(fake.files.get("Posts/_reel-routine.md")).toContain("luna-reels");
});
