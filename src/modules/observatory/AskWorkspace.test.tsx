import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AiStreamEvent } from "@/lib/ai/ai";
import type { AskOptions, AskScope, AskSource, AskTurn } from "./aiAsk";
import type { Course } from "./model";

const pdf = "Observatory/MATH117/resources/textbooks/book.pdf";
const askScope = vi.fn(async (_scope: AskScope, _turns: AskTurn[], onEvent: (e: AiStreamEvent) => void, onSources: (s: AskSource[]) => void, _signal?: AbortSignal, _options?: AskOptions) => {
  onEvent({ type: "usage", input: 1000, output: 20 });
  onSources([{ key: "r1:3", label: "Book, p. 3", code: "MATH117", pdf, page: 3 }]);
  onEvent({ type: "text", text: "It gets close {{r1:3}}" });
  onEvent({ type: "usage", input: 99_000, output: 1000 });
  onEvent({ type: "done", truncated: false });
});
const askAboutChat = vi.fn(async (_main: AskTurn[], _turns: AskTurn[], onEvent: (e: AiStreamEvent) => void) => {
  onEvent({ type: "text", text: "Side answer" });
  onEvent({ type: "done", truncated: false });
});

vi.mock("./aiAsk", async (importOriginal) => ({ ...(await importOriginal<typeof import("./aiAsk")>()), askScope, askAboutChat }));
vi.mock("./resources/ingest", () => ({
  useCourseResources: () => [
    { pdf, sidecar: "a.md", title: "Book", name: "book.pdf", type: "textbook", code: "MATH117" },
    { pdf: "Observatory/MATH117/resources/slides/w1.pdf", sidecar: "b.md", title: "Week 1", name: "w1.pdf", type: "slides", code: "MATH117" },
  ],
}));
vi.mock("./useObservatory", () => ({ useCoursesTopics: () => ({ topics: [] }) }));
vi.mock("@/lib/ai/ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/ai/ai")>()), useAiStatus: () => ({ data: { claude: { configured: true, model: "claude-opus-5-6" }, nim: { configured: false }, omniroute: { configured: false } } }) }));

const { AskWorkspace } = await import("./AskWorkspace");
const { setObservatoryAiProvider } = await import("./settings");
const { here, resetPlaces } = await import("./places");

const courses = [{ code: "MATH117", name: "Calculus 1" } as Course];
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <AskWorkspace scopeId="MATH117" courses={courses} label="Ask about MATH117" />
      </TooltipProvider>
    </QueryClientProvider>,
  );
const ask = async (label: string, text: string) => {
  fireEvent.change(await screen.findByRole("textbox", { name: label }), { target: { value: text } });
  fireEvent.submit(screen.getByRole("textbox", { name: label }).closest("form")!);
};

beforeEach(() => {
  localStorage.clear();
  resetPlaces();
  setObservatoryAiProvider("claude");
  askScope.mockClear();
});

describe("AskWorkspace", () => {
  it("saves a chat with its usage and files, and shows it again after closing", async () => {
    const first = open();
    await ask("Ask about MATH117", "What is a limit?");
    const files = within(await screen.findByRole("region", { name: "Usage and files" }));
    expect(await files.findByText("100k in, 1.0k out")).toBeInTheDocument();
    expect(files.getByText("10% of 1.00M")).toBeInTheDocument();
    const list = within(screen.getByRole("navigation", { name: "Past chats" }));
    expect(await list.findByRole("button", { name: "What is a limit?" })).toHaveAttribute("aria-current", "true");
    await ask("Ask about the answer", "Why?");
    await waitFor(() => expect(localStorage.getItem("luna-observatory-ask-chats")).toContain("Side answer"));
    first.unmount();

    open();
    expect(await screen.findByText("Side answer")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Chat" })).getByText(/It gets close/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Book, page 3" }));
    expect(here()).toMatchObject({ code: "MATH117", tab: "Resources", pdf, spot: { page: 3 } });
  });

  it("limits the AI to the ticked files and passes the chat's AI", async () => {
    open();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Week 1" }));
    await ask("Ask about MATH117", "Summarize");
    await waitFor(() => expect(askScope).toHaveBeenCalled());
    expect(askScope.mock.calls[0]![5]).toMatchObject({ ai: { provider: "claude" }, files: ["Observatory/MATH117/resources/slides/w1.pdf"], map: true, visuals: true });
  });

  it("starts, searches, renames, pins and deletes chats", async () => {
    open();
    await ask("Ask about MATH117", "First question");
    const list = within(screen.getByRole("navigation", { name: "Past chats" }));
    await list.findByRole("button", { name: "First question" });
    fireEvent.click(list.getByRole("button", { name: "New chat" }));
    await ask("Ask about MATH117", "Second question");
    await list.findByRole("button", { name: "Second question" });

    fireEvent.change(list.getByRole("textbox", { name: "Search chats" }), { target: { value: "first" } });
    expect(list.queryByRole("button", { name: "Second question" })).toBeNull();
    fireEvent.click(list.getByRole("button", { name: "Rename First question" }));
    const name = list.getByRole("textbox", { name: "New name for First question" });
    fireEvent.change(name, { target: { value: "Limits first" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(await list.findByRole("button", { name: "Limits first" })).toBeInTheDocument();
    fireEvent.change(list.getByRole("textbox", { name: "Search chats" }), { target: { value: "" } });

    fireEvent.click(list.getByRole("button", { name: "Pin Limits first" }));
    await list.findByRole("button", { name: "Unpin Limits first" });
    expect(list.getAllByRole("listitem")[0]).toHaveTextContent("Limits first");

    fireEvent.click(list.getByRole("button", { name: "Delete Second question" }));
    await waitFor(() => expect(list.queryByRole("button", { name: "Second question" })).toBeNull());
    expect(screen.queryByText(/It gets close/)).toBeNull();
  });
});
