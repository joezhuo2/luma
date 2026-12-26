import { act, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { assistantSettings } from "@/lib/assistantSettings";
import type { AskAiInput, AiStreamEvent } from "@/lib/ai";
import type { AskChat } from "@/modules/observatory/askChats";

const fake = vi.hoisted(() => ({ saved: new Map<string, unknown>(), stream: vi.fn() }));
vi.mock("@/components/MicButton", () => ({ MicButton: () => null }));
vi.mock("@/lib/ai", async (original) => ({ ...(await original<typeof import("@/lib/ai")>()), streamAi: fake.stream }));
vi.mock("@/modules/observatory/askChats", async (original) => ({
  ...(await original<typeof import("@/modules/observatory/askChats")>()),
  saveChat: async (_: string, chat: AskChat) => void fake.saved.set(chat.id, structuredClone(chat)),
  listChats: async () => [...fake.saved.values()].map((c) => ({ ...(c as AskChat), text: "" })),
  loadChat: async (_f: string, _s: string, head: { id: string }) => fake.saved.get(head.id) ?? null,
}));
const applyActions = vi.hoisted(() => vi.fn());
vi.mock("./chatAi", async (original) => ({
  ...(await original<typeof import("./chatAi")>()),
  readStudio: async () => ({ folder: "Posts", paths: [], posts: [], answers: [], comments: [], replies: [], rules: [], lessons: "", priorities: "", facts: "", guides: [] }),
  applyActions,
}));

import { signalChat } from "./chatStore";
import { SignalChat } from "./SignalChat";

const onApplied = vi.fn(async () => undefined);
const onOpen = vi.fn();
const onRule = vi.fn(async () => true);
const render = () =>
  rtlRender(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <SignalChat folder="Posts" guides={[]} platform="x" rules={[]} onApplied={onApplied} onOpen={onOpen} onRule={onRule} />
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
  vi.clearAllMocks();
  assistantSettings.set({ aiProvider: "claude" });
  signalChat.start();
  signalChat.setDraft("");
  signalChat.detach();
});

it("answers, links to what it saved, offers a rule and keeps the chat", async () => {
  reply(async (_, onEvent) => onEvent({ type: "text", text: 'Saved one.\n```luma\n[{"do":"rule","text":"No lists"}]\n```' }));
  applyActions.mockResolvedValue({ changes: [{ path: "Posts/a.md", before: null, after: "" }], problems: [], refs: [{ key: "Posts/a.md", code: "post", label: "X draft: Hi" }, { key: "No lists", code: "rule", label: "No lists" }] });
  render();
  ask("Write one");
  fireEvent.click(await screen.findByRole("button", { name: "X draft: Hi" }));
  expect(onOpen).toHaveBeenCalledWith("Posts/a.md");
  expect(onApplied).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/luma/)).toBeNull();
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

it("lists past chats and opens one", async () => {
  fake.saved.set("old", { id: "old", scope: "_signal", title: "Old chat", turns: [{ role: "user", text: "Hi" }, { role: "assistant", text: "Old answer" }], side: [], files: [], ai: null, usage: { input: 0, output: 0 }, context: 0, pinned: false, created: 1, used: 1 });
  render();
  fireEvent.click(screen.getByRole("button", { name: "Past chats" }));
  fireEvent.click(await screen.findByText("Old chat"));
  expect(await screen.findByText("Old answer")).toBeInTheDocument();
});
