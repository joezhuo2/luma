import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render as renderBare, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AiStreamEvent, AskAiInput } from "@/lib/ai/ai";
import { ledgerSettings } from "@/lib/settings/ledgerSettings";

const streamAi = vi.fn(async (_input: AskAiInput, onEvent: (e: AiStreamEvent) => void) => {
  onEvent({ type: "text", text: "**Well done** on the stop." });
  onEvent({ type: "done", truncated: false });
});
vi.mock("@/lib/ai/ai", async (orig) => ({ ...(await orig<object>()), streamAi: (...a: Parameters<typeof streamAi>) => streamAi(...a) }));

import { ANALYSIS_KEY, JournalAnalysis, shareAnalysis, useJournalAnalysis, TradeFeedback } from "./LedgerAi";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: TooltipProvider });

const input = (ai: { provider: AskAiInput["provider"]; model: string }): AskAiInput => ({ provider: ai.provider, model: ai.model || undefined, messages: [{ role: "user", content: "trade" }] });

beforeEach(() => {
  localStorage.clear();
  ledgerSettings._reset();
  streamAi.mockClear();
});

function Analysis() {
  return <JournalAnalysis state={useJournalAnalysis()} build={input} count={3} />;
}

describe("Ledger AI", () => {
  it("shows only a hint and sends nothing while the provider is None", () => {
    render(
      <>
        <TradeFeedback build={input} onSave={vi.fn()} />
        <Analysis />
      </>,
    );
    expect(screen.queryByRole("button", { name: /AI feedback|Analyze my journal/ })).not.toBeInTheDocument();
    expect(screen.getByText(/AI feedback is off/)).toHaveTextContent("Settings → The Ledger");
    expect(screen.getByText(/AI journal analysis is off/)).toBeInTheDocument();
    expect(streamAi).not.toHaveBeenCalled();
  });

  it("streams feedback for a trade and saves it to the journal", async () => {
    act(() => {
      ledgerSettings.setAiProvider("claude");
      ledgerSettings.setAiModel("claude-haiku-5-5");
    });
    const onSave = vi.fn(async () => true);
    render(<TradeFeedback build={input} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "AI feedback" }));
    expect(await screen.findByText("Well done")).toBeInTheDocument();
    expect(streamAi.mock.calls[0]![0]).toMatchObject({ provider: "claude", model: "claude-haiku-5-5" });
    fireEvent.click(screen.getByRole("button", { name: "Save to journal" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("**Well done** on the stop."));
  });

  it("shows saved feedback and can remove it", async () => {
    const onSave = vi.fn(async () => true);
    render(<TradeFeedback build={input} saved="Old *note*" savedAt="2026-03-03T12:00:00.000Z" onSave={onSave} />);
    expect(screen.getByText(/Saved AI feedback/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "AI feedback" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));
  });

  it("shows a new analysis in every open copy", async () => {
    render(
      <>
        <Analysis />
        <Analysis />
      </>,
    );
    act(() => shareAnalysis({ text: "Cut losers sooner", at: "2026-01-01T00:00:00.000Z" }));
    expect(screen.getAllByText("Cut losers sooner")).toHaveLength(2);
  });

  it("analyzes the journal and keeps the last analysis", async () => {
    act(() => ledgerSettings.setAiProvider("nim"));
    const { unmount } = render(<Analysis />);
    fireEvent.click(screen.getByRole("button", { name: "Analyze my journal" }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(ANALYSIS_KEY) ?? "null")).toMatchObject({ text: "**Well done** on the stop." }));
    expect(await screen.findByText("Well done")).toBeInTheDocument();
    unmount();
    render(<Analysis />);
    expect(screen.getByText("Well done")).toBeInTheDocument();
    expect(screen.getByText(/Last run/)).toBeInTheDocument();
  });
});
