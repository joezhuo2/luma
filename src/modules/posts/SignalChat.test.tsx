import { act, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { assistantSettings } from "@/lib/settings/assistantSettings";
import { browserDesk } from "@/lib/ai/claudeBrowser";
import type { AskAiInput, AiStreamEvent, ClaudeRunEvent, ClaudeRunInput } from "@/lib/ai/ai";
import type { AskChat } from "@/modules/observatory/askChats";

const fake = vi.hoisted(() => ({ saved: new Map<string, unknown>(), stream: vi.fn(), run: vi.fn(), chrome: vi.fn(), analysis: vi.fn(), subscription: false, browser: "never", trash: vi.fn(async () => ({ path: "" })) }));
vi.mock("@/components/MicButton", () => ({ MicButton: () => null }));
vi.mock("@/lib/ai/ai", async (original) => ({ ...(await original<typeof import("@/lib/ai/ai")>()), streamAi: fake.stream, streamRun: fake.run, fetchAiStatus: async () => ({ claude: { subscription: fake.subscription, browser: fake.browser } }) }));
vi.mock("@/lib/native/platform", async (original) => ({ ...(await original<typeof import("@/lib/native/platform")>()), isDesktop: () => true }));
vi.mock("@/lib/ai/chatImages", async (original) => ({ ...(await original<typeof import("@/lib/ai/chatImages")>()), loadImage: async (name: string) => ({ name, mediaType: "image/png", data: "AAAA" }) }));
vi.mock("@/lib/native/vaultNative", async (original) => ({ ...(await original<typeof import("@/lib/native/vaultNative")>()), readVaultBinary: async () => new ArrayBuffer(1), trashVaultPath: fake.trash }));
vi.mock("./routine", async (original) => ({ ...(await original<typeof import("./routine")>()), openChrome: fake.chrome, readyRoutine: async () => null, vaultFolder: async () => "C:\\vault" }));
vi.mock("./analysis", async (original) => ({ ...(await original<typeof import("./analysis")>()), readyAnalysis: fake.analysis }));
vi.mock("@/modules/observatory/askChats", async (original) => ({
  ...(await original<typeof import("@/modules/observatory/askChats")>()),
  saveChat: async (_: string, chat: AskChat) => void fake.saved.set(chat.id, structuredClone(chat)),
  listChats: async () => [...fake.saved.values()].map((c) => ({ ...(c as AskChat), text: "" })),
  loadChat: async (_f: string, _s: string, head: { id: string }) => fake.saved.get(head.id) ?? null,
}));
const files = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/obsidian/noteFiles", async (original) => ({
  ...(await original<typeof import("@/lib/obsidian/noteFiles")>()),
  readNoteOrNull: async (path: string) => (files.has(path) ? { content: files.get(path), mtime: 1 } : null),
}));
const applyActions = vi.hoisted(() => vi.fn());
vi.mock("./chatAi", async (original) => ({
  ...(await original<typeof import("./chatAi")>()),
  readStudio: async () => ({ folders: OLD, paths: [], posts: [], answers: [], comments: [], replies: [], rules: [], lessons: "", priorities: "", facts: "", guides: [], studied: [] }),
  applyActions,
  recentWork: async () => "Merged a PR",
  draftRefs: async (_: string, paths: Iterable<string>) => [...paths].map((key) => ({ key, code: "post", label: "X draft: Hi" })),
}));

import { signalChats } from "./chatStore";
import { SignalChat } from "./SignalChat";
import { EMPTY_POST, type Post } from "./model";
import type { SyncResult } from "./syncPosts";
import { OLD } from "./testFolders";

const signalChat = signalChats.x;
const onApplied = vi.fn(async () => undefined);
const onRan = vi.fn(async () => undefined);
const onOpen = vi.fn();
const sync = vi.fn<() => Promise<SyncResult | null>>();
const onRule = vi.fn(async () => true);
let cards: Post[] = [];
const render = () =>
  rtlRender(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <SignalChat w={3} h={2} folders={OLD} guides={{ x: [], linkedin: [] }} platform="x" rules={[]} cards={cards} onApplied={onApplied} onRan={onRan} onOpen={onOpen} onRule={onRule} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Ask about your posts");
const ask = (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.keyDown(box(), { key: "Enter" });
};
type Stream = (input: AskAiInput, onEvent: (e: AiStreamEvent) => void, signal: AbortSignal) => Promise<void>;
const reply = (work: Stream) => fake.stream.mockImplementation(work);

beforeEach(() => {
  localStorage.clear();
  fake.saved.clear();
  cards = [];
  files.clear();
  vi.clearAllMocks();
  fake.browser = "never";
  fake.chrome.mockResolvedValue(true);
  fake.analysis.mockResolvedValue([]);
  sync.mockResolvedValue(null);
  assistantSettings.set({ aiProvider: "claude" });
  signalChat.start();
  signalChat.setDraft("");
  signalChat.detach();
  signalChat.setImages([]);
  fake.subscription = false;
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => undefined;
});

it("answers, links to what it saved, offers a rule and keeps the chat", async () => {
  reply(async (_, onEvent) => onEvent({ type: "text", text: 'Saved one.\n```luna\n[{"do":"rule","text":"No lists"}]\n```' }));
  applyActions.mockResolvedValue({ changes: [{ path: "Posts/a.md", before: null, after: "" }], problems: [], refs: [{ key: "Posts/a.md", code: "post", label: "X draft: Hi" }, { key: "No lists", code: "rule", label: "No lists" }] });
  render();
  ask("Write one");
  fireEvent.click(await screen.findByRole("button", { name: "X draft: Hi" }));
  expect(onOpen).toHaveBeenCalledWith("Posts/a.md");
  expect(onApplied).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/luna/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save this rule" }));
  await waitFor(() => expect(onRule).toHaveBeenCalledWith("No lists"));
  expect([...fake.saved.values()]).toMatchObject([{ title: "Write one", turns: [{ role: "user" }, { role: "assistant", text: "Saved one." }] }]);
});

it("goes on answering when the page is left, and opens the same chat again", async () => {
  let done = () => {};
  reply((_, onEvent) => new Promise((ok) => (done = () => (onEvent({ type: "text", text: "Still here" }), ok()))));
  const first = render();
  ask("How did it do?");
  await waitFor(() => expect(fake.stream).toHaveBeenCalled());
  first.unmount();
  await act(async () => done());
  render();
  expect(await screen.findByText("Still here")).toBeInTheDocument();
});

it("gives the question back when the AI fails, and sends once for two quick presses", async () => {
  reply(async () => Promise.reject(new Error("offline")));
  signalChat.attach("X post\nHello");
  render();
  ask("Why?");
  fireEvent.keyDown(box(), { key: "Enter" });
  await waitFor(() => expect(box()).toHaveValue("Why?"));
  expect(screen.getByText(/Hello/)).toBeInTheDocument();
  expect(fake.stream).toHaveBeenCalledTimes(1);
});

it("keeps a new name given while the drafts finish", async () => {
  const job = {
    folders: OLD,
    onSaved: () => undefined,
    onRan: async () => void signalChat.patch("Posts", signalChat.get().chat, { title: "My name" }, () => undefined),
  };
  await act(async () => void (await signalChat.draft(job, "Draft X posts", "Drafting X posts…", async () => [])));
  const { chat } = signalChat.get();
  expect(chat.turns).toHaveLength(2);
  expect(chat.title).toBe("My name");
  expect(fake.saved.get(chat.id)).toMatchObject({ title: "My name" });
});

it("hides the attached quote in privacy mode", () => {
  render();
  act(() => signalChat.attach("A private line"));
  expect(screen.getByText("A private line")).toHaveAttribute("data-private");
});

it("lists past chats and opens one", async () => {
  fake.saved.set("old", { id: "old", scope: "_signal", title: "Old chat", turns: [{ role: "user", text: "Hi" }, { role: "assistant", text: "Old answer" }], side: [], files: [], ai: null, usage: { input: 0, output: 0 }, context: 0, pinned: false, created: 1, used: 1 });
  render();
  fireEvent.click(screen.getByRole("button", { name: "Past chats" }));
  fireEvent.click(await screen.findByText("Old chat"));
  expect(await screen.findByText("Old answer")).toBeInTheDocument();
});

type Run = (input: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void, signal: AbortSignal) => Promise<void>;
const claude = (work: Run) => fake.run.mockImplementation(work);
const startRun = () => act(async () => void signalChat.run({ folders: OLD, sync, onSaved: () => undefined, onRan }));

it("runs today inside the chat, shows each step, and goes on in the same session without an API provider", async () => {
  assistantSettings.set({ aiProvider: "none" });
  let done = () => {};
  claude((_, onEvent) => new Promise((ok) => {
    onEvent({ type: "step", text: "Opening x.com…" });
    done = () => (onEvent({ type: "file", path: "Posts/a.md" }), onEvent({ type: "done", text: "Skip today" }), ok());
  }));
  render();
  await startRun();
  expect(await screen.findByText("Opening x.com…")).toHaveClass("text-shimmer");
  expect(signalChat.running()).toBe("run");
  const first = fake.run.mock.calls[0][0] as ClaudeRunInput;
  expect(first).toMatchObject({ dir: "C:\\vault", folder: "Posts", resume: false });
  expect(first.text).toContain("Merged a PR");
  await act(async () => done());
  expect(await screen.findByText("Skip today")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "X draft: Hi" })).toBeInTheDocument();
  expect(onRan).toHaveBeenCalledTimes(1);

  claude(async (_, onEvent) => onEvent({ type: "done", text: "Because it is Sunday" }));
  ask("Why?");
  expect(await screen.findByText("Because it is Sunday")).toBeInTheDocument();
  expect(fake.run.mock.calls[1][0]).toMatchObject({ session: first.session, resume: true, text: expect.stringMatching(/^The user says:\nWhy\?\n\nIt is .*These rules come from Luna/s) });
  expect(fake.stream).not.toHaveBeenCalled();
});

it("runs the agents of two sites at once, each in a chat and history of its own, with what it thought", async () => {
  const answers: (() => void)[] = [];
  claude((input, onEvent, signal) => new Promise((ok, fail) => {
    signal.addEventListener("abort", () => fail(new Error("Stopped")));
    onEvent({ type: "thought", text: "Weigh it up" });
    onEvent({ type: "tool", id: "1", name: "Read", text: "a.md" });
    answers.push(() => (onEvent({ type: "done", text: input.text.includes("only for X") ? "X answer" : "LinkedIn answer" }), ok()));
  }));
  const job = { folders: OLD, sync, onSaved: () => undefined, onRan };
  render();
  await act(async () => {
    void signalChats.x.run(job);
    void signalChats.linkedin.run(job);
  });
  await waitFor(() => expect(answers).toHaveLength(2));
  expect([signalChats.x.running(), signalChats.linkedin.running(), signalChats.instagram.running()]).toEqual(["run", "run", null]);
  act(() => signalChats.linkedin.stop());
  await waitFor(() => expect(signalChats.linkedin.running()).toBeNull());
  expect(signalChats.x.running()).toBe("run");
  await act(async () => answers[0]!());
  expect(await screen.findByText("X answer")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "1 thought, 1 tool call" })).toHaveAttribute("aria-expanded", "false");
  expect(signalChats.x.get().chat).toMatchObject({ site: "x", turns: [{}, { steps: [{ kind: "thought", text: "Weigh it up" }, { kind: "tool", name: "Read" }] }] });
  expect(signalChats.linkedin.get().chat.id).not.toBe(signalChats.x.get().chat.id);
  signalChats.linkedin.start();
});

it("starts one run for two quick presses, and leaves no empty chat when it could not start", async () => {
  fake.chrome.mockRejectedValue(new Error("no Chrome"));
  claude(async () => Promise.reject(new Error("Claude Code is not installed")));
  render();
  await act(async () => {
    void signalChat.run({ folders: OLD, sync, onSaved: () => undefined, onRan });
    void signalChat.run({ folders: OLD, sync, onSaved: () => undefined, onRan });
  });
  await waitFor(() => expect(signalChat.running()).toBeNull());
  expect(fake.run).toHaveBeenCalledTimes(1);
  expect(signalChat.get().chat.turns).toEqual([]);
  expect(fake.saved.size).toBe(0);
});

it("syncs before Claude starts, and passes on what is new", async () => {
  let synced = () => {};
  sync.mockImplementation(() => new Promise((ok) => (synced = () => ok({ changes: [], added: 1, updated: 0, comments: 0, replies: 0, signedOut: [], problems: [] }))));
  fake.analysis.mockResolvedValue(["- `1 · 5 views, 0 likes, 0 comments` (X, Posts/a.md): new"]);
  claude(async (_, onEvent) => onEvent({ type: "done", text: "Two drafts" }));
  render();
  await startRun();
  expect(await screen.findByText("Syncing your posts and comments…")).toBeInTheDocument();
  expect(fake.analysis).not.toHaveBeenCalled();
  expect(fake.run).not.toHaveBeenCalled();
  await act(async () => synced());
  expect(await screen.findByText("Two drafts")).toBeInTheDocument();
  expect((fake.run.mock.calls[0][0] as ClaudeRunInput).text).toContain("(X, Posts/a.md): new");
});

it("stops at once during the sync, and never starts Claude after it", async () => {
  let synced = () => {};
  sync.mockImplementation(() => new Promise((ok) => (synced = () => ok(null))));
  render();
  await startRun();
  await act(async () => signalChat.stop());
  expect(signalChat.running()).toBeNull();
  await act(async () => synced());
  expect(signalChat.running()).toBeNull();
  expect(fake.run).not.toHaveBeenCalled();
});

it("says a run stopped when Luna closed in the middle, and can go on with it", async () => {
  render();
  act(() => signalChat.show({ ...signalChat.get().chat, id: "cut", session: "s", turns: [{ role: "user", text: "Run today" }] }));
  expect(await screen.findByText(/This stopped before it was done/)).toBeInTheDocument();
  expect(box()).toHaveValue("");
});

it("shows links instead of card text, also in saved chats and when a later answer repeats it", async () => {
  cards = [{ ...EMPTY_POST, path: "Posts/a.md", idea: "cache", text: "the cache got twice as fast", date: "" }];
  const sources = [{ key: "Posts/a.md", code: "post", label: "X draft: the cache got twice as fast" }];
  signalChat.show({
    id: "links",
    scope: "_signal",
    title: "Old chat",
    turns: [
      { role: "user", text: "Run today" },
      { role: "assistant", text: "No LinkedIn post today.\n\n> the cache got twice as fast", sources },
      { role: "user", text: "Again" },
      { role: "assistant", text: "```\nthe cache got twice as fast\n```" },
    ],
    side: [],
    files: [],
    ai: null,
    usage: { input: 0, output: 0 },
    context: 0,
    pinned: false,
    created: 1,
    used: 1,
  });
  render();
  expect(await screen.findByText("No LinkedIn post today.")).toBeInTheDocument();
  expect(screen.queryByText(/twice as fast/)).toBeNull();
  const links = screen.getAllByRole("button", { name: "X draft: cache" });
  expect(links).toHaveLength(2);
  fireEvent.click(links[1]);
  expect(onOpen).toHaveBeenCalledWith("Posts/a.md");
});

it("holds a draft back while it is written, and keeps it out of the saved reply", async () => {
  let done = () => {};
  claude((_, onEvent) => new Promise((ok) => {
    files.set("Posts/a.md", "---\ntype: post\nidea: cache\n---\nthe cache got twice as fast\n");
    onEvent({ type: "file", path: "Posts/a.md" });
    onEvent({ type: "text", text: "Skip LinkedIn today.\n\n> the cache got twi" });
    done = () => (onEvent({ type: "done", text: "Skip LinkedIn today.\n\n> the cache got twice as fast" }), ok());
  }));
  render();
  await startRun();
  expect(await screen.findByText("Writing the cards…")).toHaveClass("text-shimmer");
  expect(screen.getByText("Skip LinkedIn today.")).toBeInTheDocument();
  expect(screen.queryByText(/the cache got/)).toBeNull();
  await act(async () => done());
  await waitFor(() => expect(signalChat.running()).toBeNull());
  expect(signalChat.get().chat.turns[1]).toMatchObject({ text: "Skip LinkedIn today.", sources: [{ key: "Posts/a.md" }] });
  expect(screen.queryByText("Writing the cards…")).toBeNull();
});

type CodeRun = (input: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void, signal?: AbortSignal, chat?: string) => Promise<void>;
const IMAGE = "Posts/_chats/images/a1.png";

it("answers through Claude Code on a Claude plan, and leaves the browser to the setting", async () => {
  fake.browser = "ask";
  fake.subscription = true;
  const run = vi.fn<CodeRun>(async (_, onEvent) => {
    onEvent({ type: "text", text: "Let me look" });
    onEvent({ type: "step", text: "Looking in Chrome…" });
    onEvent({ type: "file", path: "Posts/r.md" });
    onEvent({ type: "done", text: "Ann is waiting." });
  });
  fake.run.mockImplementation(run);
  render();
  ask("Check the new comments and draft responses");
  expect(await screen.findByText("Ann is waiting.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "X draft: Hi" })).toBeInTheDocument();
  expect(screen.queryByText("Let me look")).toBeNull();
  expect(fake.chrome).not.toHaveBeenCalled();
  expect(run.mock.calls[0]![3]).toBe(signalChat.get().chat.id);
  expect(fake.stream).not.toHaveBeenCalled();
  const input = run.mock.calls[0]![0];
  expect(input).toMatchObject({ mode: "chat", folder: "Posts", dir: "C:\\vault", images: [], resume: false, model: "opus", effort: "high" });
  expect(input.text).toContain("linkedin.com/notifications");
  expect(applyActions).not.toHaveBeenCalled();
  ask("Make it shorter");
  await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  const next = run.mock.calls[1]![0];
  expect(next).toMatchObject({ mode: "chat", resume: true, session: input.session });
  expect(next.text).toMatch(/^The user says:\nMake it shorter/);
  await waitFor(() => expect(signalChat.get().live).toBeNull());
});

it.each([["Allow this time", true], ["Not now", undefined]] as const)("offers the browser when it is off and the question needs it: %s", async (button, once) => {
  fake.subscription = true;
  fake.run.mockImplementation(async (_: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => onEvent({ type: "done", text: "Fine" }));
  render();
  ask("Check my notifications");
  const press = await screen.findByRole("button", { name: button });
  expect(screen.getByRole("alert")).toHaveTextContent("This needs the browser");
  expect(fake.run).not.toHaveBeenCalled();
  fireEvent.click(press);
  expect(await screen.findByText("Fine")).toBeInTheDocument();
  expect(fake.run.mock.calls[0]![0].once).toBe(once);
});

it("asks nothing about the browser for a plain question, and stops while it waits", async () => {
  fake.subscription = true;
  fake.run.mockImplementation(async (_: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => onEvent({ type: "done", text: "Fine" }));
  render();
  ask("Write a post about Nova");
  expect(await screen.findByText("Fine")).toBeInTheDocument();
  expect(fake.run.mock.calls[0]![0].once).toBeUndefined();
  ask("Check my notifications");
  await screen.findByRole("button", { name: "Allow this time" });
  act(() => signalChat.stop());
  await waitFor(() => expect(signalChat.get().live).toBeNull());
  expect(fake.run).toHaveBeenCalledTimes(1);
});

it("shows a browser request in the chat, and hides it once answered", async () => {
  fake.browser = "ask";
  fake.subscription = true;
  const reply = vi.fn(async () => undefined);
  let finish = () => undefined as void;
  fake.run.mockImplementation(async (_: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void, _signal: AbortSignal, chat: string) => {
    browserDesk.run(chat).event({ type: "browser", id: "1", tool: "navigate", input: { url: "https://x.com" }, site: "", always: false }, reply);
    await new Promise<void>((resolve) => (finish = resolve));
    onEvent({ type: "done", text: "Fine" });
  });
  render();
  ask("Look at x.com");
  fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
  await waitFor(() => expect(reply).toHaveBeenCalledWith("1", expect.objectContaining({ allow: false })));
  expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  finish();
  expect(await screen.findByText("Fine")).toBeInTheDocument();
});

it("sends attached images, shows them in the chat, enlarges them, and gives them back when it fails", async () => {
  reply(async () => Promise.reject(new Error("offline")));
  signalChat.setImages([IMAGE, "Posts/_chats/images/b2.jpg"]);
  render();
  fireEvent.click(screen.getByRole("button", { name: "Remove image 2" }));
  await waitFor(() => expect(fake.trash).toHaveBeenCalledWith("Posts/_chats/images/b2.jpg"));
  fireEvent.click(screen.getByRole("button", { name: "Send to the chat" }));
  await waitFor(() => expect(signalChat.get().live).toBeNull());
  expect(signalChat.get()).toMatchObject({ images: [IMAGE], draft: "" });
  reply(async (_, onEvent) => onEvent({ type: "text", text: "A chart" }));
  fireEvent.click(screen.getByRole("button", { name: "Send to the chat" }));
  expect(await screen.findByText("A chart")).toBeInTheDocument();
  expect((fake.stream.mock.calls[1]![0] as AskAiInput).messages[0]!.content).toMatchObject([{ type: "text" }, { type: "image", data: "AAAA" }]);
  expect(signalChat.get().images).toEqual([]);
  expect(signalChat.get().chat.turns[0]!.images).toEqual([IMAGE]);
  expect(screen.queryByRole("button", { name: /Remove image/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Enlarge image 1" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});

it("starts a session for an older chat with what was said before", async () => {
  fake.subscription = true;
  fake.run.mockImplementation(async (_: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => onEvent({ type: "done", text: "Fine" }));
  act(() => void signalChat.patch("Posts", signalChat.get().chat, { turns: [{ role: "user", text: "Which hook?" }, { role: "assistant", text: "The first one" }] }, () => undefined));
  render();
  ask("Why?");
  expect(await screen.findByText("Fine")).toBeInTheDocument();
  expect(fake.run.mock.calls[0]![0].text).toContain("The chat so far:\n\nThe user:\nWhich hook?\n\nYou:\nThe first one");
  expect(signalChat.get().chat).toMatchObject({ mode: "chat", session: fake.run.mock.calls[0]![0].session });
});

it("goes on in a new session when Claude no longer has the old one", async () => {
  fake.subscription = true;
  fake.run.mockImplementationOnce(async (_: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => onEvent({ type: "done", text: "The first one" }));
  render();
  ask("Which hook?");
  expect(await screen.findByText("The first one")).toBeInTheDocument();
  await waitFor(() => expect(signalChat.get().live).toBeNull());
  fake.run.mockRejectedValueOnce(new Error("This chat can't go on any more. Start a new one."));
  fake.run.mockImplementationOnce(async (_: ClaudeRunInput, onEvent: (e: ClaudeRunEvent) => void) => onEvent({ type: "done", text: "Because it is short" }));
  ask("Why?");
  expect(await screen.findByText("Because it is short")).toBeInTheDocument();
  const [first, lost, again] = fake.run.mock.calls.map((c) => c[0] as ClaudeRunInput);
  expect(lost).toMatchObject({ resume: true, session: first!.session });
  expect(again).toMatchObject({ resume: false, mode: "chat" });
  expect(again!.session).not.toBe(first!.session);
  expect(again!.text).toContain("You:\nThe first one");
  expect(signalChat.get().chat.session).toBe(again!.session);
});
