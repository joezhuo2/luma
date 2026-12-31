import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { beforeEach, expect, it, vi } from "vitest";
import { AiChat, type ChatRun } from "./AiChat";
import { selectedText, splitQuote, withQuote } from "./quote";

const turns = [{ role: "user" as const, text: "Help" }, { role: "assistant" as const, text: "First line here.\n\nSecond line there." }];
const run = vi.fn<ChatRun>();

beforeEach(() => {
  run.mockReset();
  window.getSelection()?.removeAllRanges();
});

const select = (from: HTMLElement, to = from) => {
  window.getSelection()!.setBaseAndExtent(from.firstChild!, 0, to.firstChild!, to.textContent!.length);
  fireEvent(document, new Event("selectionchange"));
};
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Ask");

it("asks about the highlighted answer text when the user types, without firing page shortcuts", async () => {
  run.mockImplementation(async (_t, onEvent) => onEvent({ type: "text", text: "Because." }));
  const shortcut = vi.fn();
  document.addEventListener("keydown", shortcut);
  render(<AiChat run={run} label="Ask" placeholder="Ask" initialTurns={turns} />, { wrapper: TooltipProvider });
  select(await screen.findByText("First line here."), screen.getByText("Second line there."));
  fireEvent.keyDown(document.body, { key: "f" });
  document.removeEventListener("keydown", shortcut);
  expect(shortcut).not.toHaveBeenCalled();
  expect(box()).toHaveFocus();
  expect(screen.getByRole("button", { name: "Do not ask about the highlighted text" })).toBeInTheDocument();
  fireEvent.change(box(), { target: { value: "Why?" } });
  fireEvent.click(screen.getByRole("button", { name: "Ask the AI" }));
  await waitFor(() => expect(screen.getByText("Because.")).toBeInTheDocument());
  expect(run.mock.calls[0]![0].at(-1)).toEqual({ role: "user", text: "> First line here.\n> Second line there.\n\nWhy?" });
  expect(screen.getByText("Why?")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Do not ask about the highlighted text" })).toBeNull();
});

it("keeps the quote when the question box is clicked, drops it on request and restores it after an error", async () => {
  run.mockRejectedValue(new Error("offline"));
  render(<AiChat run={run} label="Ask" placeholder="Ask" initialTurns={turns} />, { wrapper: TooltipProvider });
  select(await screen.findByText("First line here."));
  const drop = await screen.findByRole("button", { name: "Do not ask about the highlighted text" });
  act(() => box().focus());
  fireEvent.change(box(), { target: { value: "Why?" } });
  fireEvent.click(screen.getByRole("button", { name: "Ask the AI" }));
  await waitFor(() => expect(box()).toHaveValue("Why?"));
  expect(run.mock.calls[0]![0].at(-1)!.text).toBe("> First line here.\n\nWhy?");
  fireEvent.click(await screen.findByRole("button", { name: "Do not ask about the highlighted text" }));
  expect(drop).not.toBeInTheDocument();
});

it("ignores a selection outside the chat", async () => {
  render(<><p>Elsewhere</p><AiChat run={run} label="Ask" placeholder="Ask" initialTurns={turns} /></>, { wrapper: TooltipProvider });
  select(screen.getByText("Elsewhere"));
  fireEvent.keyDown(document.body, { key: "f" });
  expect(box()).not.toHaveFocus();
});

it("quotes math as its TeX source and round-trips a quote", () => {
  const log = document.createElement("div");
  log.innerHTML = '<p>So <span class="katex"><span class="katex-mathml"><annotation>x^2</annotation></span><span class="katex-html">x2</span></span> grows</p>';
  document.body.append(log);
  window.getSelection()!.selectAllChildren(log);
  expect(selectedText(log)).toBe("So $x^2$ grows");
  log.remove();
  expect(splitQuote(withQuote("a\nb", "c\n\nd"))).toEqual({ quote: "a\nb", text: "c\n\nd" });
  expect(splitQuote("plain")).toEqual({ quote: "", text: "plain" });
});
