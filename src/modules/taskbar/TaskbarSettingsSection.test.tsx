import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";

const api = vi.hoisted(() => ({ info: vi.fn(), set: vi.fn(), hooksInstalled: vi.fn(), setHooks: vi.fn(), stocks: vi.fn(), setStocks: vi.fn() }));
vi.mock("./api", () => ({ taskbarApi: api, TASKBAR_CHANGED_EVENT: "taskbar://changed" }));
vi.mock("@/lib/native/platform", () => ({ isDesktop: () => true }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => undefined)) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const Row = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <div role="group" aria-label={title}>
    {description}
    {children}
  </div>
);
const flip = (name: string) => fireEvent.click(screen.getByRole("switch", { name }));

let saved: Record<string, unknown>;

async function mount() {
  vi.resetModules();
  const { TaskbarSettingsSection } = await import("./TaskbarSettingsSection");
  render(<TaskbarSettingsSection Row={Row} />, { wrapper: TooltipProvider });
  await screen.findByRole("switch", { name: "Luna taskbar" });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  saved = { enabled: true };
  api.info.mockImplementation(async () => ({ supported: true, running: true, config: saved }));
  api.set.mockImplementation(async (changes: Record<string, unknown>) => {
    saved = { ...saved, ...changes };
    return { supported: true, running: true, config: saved };
  });
  api.hooksInstalled.mockResolvedValue(true);
  api.stocks.mockResolvedValue({ tickers: ["AAPL"], pinnedTicker: "AAPL", quoteRange: null });
  api.setStocks.mockResolvedValue(undefined);
});

describe("TaskbarSettingsSection", () => {
  it("has a switch for every ring and item", async () => {
    await mount();
    for (const name of ["CPU ring", "RAM ring", "Integrated GPU ring", "GPU ring", "Disk ring", "Network ring", "AI plan ring", "Weather", "Clock"]) {
      expect(screen.getByRole("switch", { name })).toBeChecked();
    }
    flip("Disk ring");
    flip("GitHub");
    await waitFor(() => expect(api.set).toHaveBeenCalledTimes(2));
    expect(api.set).toHaveBeenLastCalledWith({ items: ["mail", "tasks", "trades", "financials", "observatory", "orbit", "weather", "cpu", "ram", "igpu", "gpu", "network", "limits", "github", "clock", "calendar"] });
    expect(screen.getByRole("switch", { name: "Disk ring" })).not.toBeChecked();
  });

  it("hides the taskbar while apps are open, and stops again", async () => {
    await mount();
    flip("Hide while apps are open");
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith({ hide: "always" }));
    flip("Hide while apps are open");
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith({ hide: "never" }));
  });

  it("shows only the main switch while off, and goes back when it cannot start", async () => {
    saved = { enabled: false };
    await mount();
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    api.set.mockRejectedValue("The taskbar could not start");
    flip("Luna taskbar");
    await waitFor(() => expect(screen.getByRole("switch", { name: "Luna taskbar" })).not.toBeChecked());
    const { toast } = await import("sonner");
    expect(toast.error).toHaveBeenCalled();
  });

  it("offers a start when it stopped by itself", async () => {
    api.info.mockImplementation(async () => ({ supported: true, running: false, config: saved }));
    await mount();
    fireEvent.click(within(screen.getByRole("group", { name: "The taskbar is not running" })).getByRole("button", { name: "Start" }));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith({ enabled: true }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "The taskbar is not running" })).toBeNull());
  });

  it("forgets what the Downloads tidy-up learned, and offers it only while it is on", async () => {
    await mount();
    fireEvent.click(within(screen.getByRole("group", { name: "What it learned" })).getByRole("button", { name: "Forget" }));
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith({ downloadsSince: expect.any(Number) }));
    flip("Downloads tidy-up");
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith({ downloads: false }));
    expect(screen.queryByRole("group", { name: "What it learned" })).toBeNull();
  });

  it("changes the recording key, refuses the screenshot key, and hides both while Windows keeps them", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Change the screen recording key" }));
    const box = await screen.findByRole("textbox", { name: "Press a new key combination" });
    fireEvent.keyDown(box, { code: "KeyS", key: "S", metaKey: true, shiftKey: true });
    expect(screen.getByText("Shift + Win + S is already used by Screenshot.")).toBeInTheDocument();
    fireEvent.keyDown(box, { code: "F9", key: "F9", ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith({ recordKey: "Ctrl+F9" }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Press a new key combination" })).toBeNull());
    flip("Screenshots and recording");
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith({ takeover: { capture: false } }));
    expect(screen.queryByRole("group", { name: "Screenshot" })).toBeNull();
  });

  it("removes a pinned ticker from both places", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Remove AAPL" }));
    expect(api.setStocks).toHaveBeenCalledWith({ tickers: [], pinnedTicker: null, quoteRange: null });
  });

  it("carries the island's choices over once", async () => {
    saved = {};
    localStorage.setItem("island.settings", JSON.stringify({ pill: { ram: false } }));
    await mount();
    expect(api.set).toHaveBeenCalledTimes(1);
    expect(api.set.mock.calls[0][0]).toMatchObject({ items: expect.not.arrayContaining(["ram"]) });
    expect(localStorage.getItem("island.settings")).toBeNull();
  });
});
