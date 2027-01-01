import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import HomePage from "@/components/views/HomePage";
import { CardFrame } from "@/components/cards/CardFrame";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cardLayouts } from "@/lib/cards/cardLayout";
import { moduleById } from "@/modules/registry";
import { cardPins, PINS_KEY, readPins } from "./cardPins";

vi.mock("@/components/OnboardingCard", () => ({ default: () => null }));
vi.mock("@/components/views/NowCard", () => ({ default: () => null }));
vi.mock("@/lib/settings/installedModules", async (original) => {
  return { ...(await original<object>()), useInstalledModules: () => ({ uninstalled }) };
});

vi.stubGlobal("DOMRect", { fromRect: (r: object) => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, ...r }) });

let uninstalled: string[] = [];
const pin = { page: "orbit" as const, id: "habits", label: "Habits", size: { w: 1, h: 2 } };
const load = vi.spyOn(moduleById.orbit, "cards" as never) as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  cardLayouts._reset();
  cardPins._reset();
  uninstalled = Object.keys(moduleById).filter((id) => id !== "orbit" && id !== "home");
  load.mockReset();
  load.mockResolvedValue({ default: [{ id: "habits", label: "Habits", defaultSize: { w: 1, h: 2 }, pinnable: true, render: () => <CardFrame>Pinned habits</CardFrame> }] });
});

vi.mock("@/hooks/useOrbitReview", () => ({ useOrbitTeaser: () => null, useOrbitReady: () => ({ unseen: [] }) }));
vi.mock("@/hooks/useHabits", () => ({ useHabitsData: () => ({ data: undefined }) }));

describe("pins", () => {
  it("keeps only valid pins, once each", () => {
    expect(readPins([pin, pin, { ...pin, page: "nowhere" }, { ...pin, size: { w: 9, h: 1 } }, null, "x"])).toEqual([pin]);
    expect(readPins("broken")).toEqual([]);
    localStorage.setItem(PINS_KEY, "{oops");
    cardPins._reset();
    expect(cardPins.getState()).toEqual([]);
  });

  it("loads no page's cards while nothing is pinned", () => {
    render(<HomePage />, { wrapper: TooltipProvider as never });
    expect(load).not.toHaveBeenCalled();
  });

  it("shows a pinned card at home, opens its page and takes it off again", async () => {
    const go = vi.fn();
    render(<HomePage onNavigate={go} />, { wrapper: TooltipProvider as never });
    act(() => cardPins.add(pin));
    fireEvent.click(await screen.findByText("Pinned habits"));
    expect(go).toHaveBeenCalledWith("orbit");
    fireEvent.contextMenu(screen.getByText("Pinned habits"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Unpin from home" }));
    await waitFor(() => expect(screen.queryByText("Pinned habits")).toBeNull());
    expect(JSON.parse(localStorage.getItem(PINS_KEY)!)).toEqual([]);
  });

  it("offers another try when the card cannot load", async () => {
    load.mockRejectedValueOnce(new Error("offline"));
    cardPins.add(pin);
    render(<HomePage />, { wrapper: TooltipProvider as never });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Pinned habits")).toBeInTheDocument();
  });
});
