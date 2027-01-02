import { beforeEach, expect, it, vi } from "vitest";
import type { ClaudeRunEvent, ClaudeRunInput } from "@/lib/ai/ai";

const fake = vi.hoisted(() => ({ run: vi.fn(), invoke: vi.fn(), trash: vi.fn(async () => ({ path: "" })), heard: vi.fn(async () => "hello there"), files: new Map<string, string>(), images: 0 }));
vi.mock("@tauri-apps/api/core", async (original) => ({ ...(await original<object>()), invoke: fake.invoke }));
vi.mock("@/lib/ai/ai", async (original) => ({ ...(await original<object>()), streamRun: fake.run }));
vi.mock("@/lib/ai/voice", async (original) => ({ ...(await original<object>()), transcribeSamples: fake.heard }));
vi.mock("@/lib/ai/chatImages", async (original) => ({ ...(await original<object>()), saveImage: async () => `Posts/_chats/images/f${++fake.images}.jpg` }));
vi.mock("@/lib/native/vaultNative", async (original) => ({ ...(await original<object>()), trashVaultPath: fake.trash }));
vi.mock("../routine", async (original) => ({ ...(await original<object>()), vaultFolder: async () => "C:\\vault" }));
vi.mock("@/modules/observatory/askChats", async (original) => ({ ...(await original<object>()), saveChat: async () => undefined }));
vi.mock("@/lib/obsidian/noteFiles", async (original) => ({ ...(await original<object>()), readNoteOrNull: async (path: string) => (fake.files.has(path) ? { content: fake.files.get(path), mtime: 1 } : null) }));

import { signalChats } from "../chatStore";
import { readStudied } from "../studied";
import { samplesOf, watchSteps } from "./watch";
import { OLD } from "../testFolders";

const NOTE = "Posts/_studied.md";
const job = { folders: OLD, onSaved: () => undefined, onRan: async () => undefined };
const reel = (code: string, works = "x") => `## https://www.instagram.com/reel/${code}/\n- works: ${works}\n`;
const runs = () => fake.run.mock.calls.map(([input]) => input as ClaudeRunInput);
const find = async () => ({ text: "find", mode: "look" as const, session: "s1", resume: false });
const film = (code: string) => ({ state: "done", found: 0, posts: [{ code, seconds: 12.34, frames: "data:image/jpeg;base64,AAAA", sound: "AAAA" }] });

const study = async (count: number, added: string[], picked: string[] = []) => {
  const before = readStudied(fake.files.get(NOTE) ?? null);
  fake.run.mockImplementation(async (input: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => {
    if (input.text === "find") fake.files.set(NOTE, `${added.map((c) => reel(c)).join("\n")}\n${fake.files.get(NOTE) ?? ""}`);
    onEvent({ type: "done", text: "ok" });
  });
  const { steps, clean } = watchSteps(OLD, find, before, picked, count);
  await signalChats.instagram.work(job, "Study", steps).finally(clean);
};

beforeEach(() => {
  vi.clearAllMocks();
  fake.files.clear();
  fake.images = 0;
  fake.invoke.mockImplementation(async (_: string, { code }: { code: string }) => film(code));
  signalChats.instagram.start();
});

it("shows Claude the frames and words of the new reels only, in the same session, and clears them away", async () => {
  fake.files.set(NOTE, reel("OldOld1"));
  await study(6, ["NewNew1", "NewNew2"]);
  expect(fake.invoke.mock.calls.map(([, args]) => args.code)).toEqual(["NewNew1", "NewNew2"]);
  expect(runs()[1]).toMatchObject({ session: "s1", resume: true, mode: "look", images: ["Posts/_chats/images/f1.jpg", "Posts/_chats/images/f2.jpg"] });
  expect(runs()[1].text).toContain('1. https://www.instagram.com/reel/NewNew1/, 12.3 seconds long. Said: "hello there"');
  expect(fake.trash).toHaveBeenCalledTimes(2);
});

it("watches a picked reel again, and names the ones it could not open", async () => {
  fake.files.set(NOTE, `${reel("Picked1")}\n${reel("Picked2")}`);
  fake.invoke.mockImplementationOnce(async () => ({ state: "changed", found: 0, posts: [] }));
  await study(1, [], ["https://www.instagram.com/reel/Picked1/", "https://www.instagram.com/reel/Picked2/"]);
  expect(runs()[1].images).toHaveLength(1);
  expect(runs()[1].text).toContain("leave their sections as they are: https://www.instagram.com/reel/Picked1/");
});

it("keeps the lessons from the text when no video opens", async () => {
  fake.invoke.mockRejectedValue(new Error("no"));
  await study(6, ["NewNew1"]);
  expect(runs()).toHaveLength(1);
});

it("sends more than ten reels in two messages", async () => {
  await study(12, Array.from({ length: 12 }, (_, i) => `NewReel${i}`));
  expect(runs().map((r) => r.images?.length ?? 0)).toEqual([0, 10, 2]);
});

it("reads the sound as samples", () => {
  expect([...samplesOf(btoa(String.fromCharCode(0, 0x40, 0, 0xc0)))]).toEqual([0.5, -0.5]);
});
