import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CardDef } from "@/components/cards/card";

const h = vi.hoisted(() => ({ cityId: null as string | null }));
vi.mock("@/components/cards/CardControls", () => ({ CardControls: () => null }));
vi.mock("@/components/cards/PresetMenu", () => ({ PresetMenu: () => null }));
vi.mock("@/components/cards/CardGrid", () => ({
  CardGrid: ({ cards }: { cards: CardDef[] }) => <>{cards.find((c) => c.id === "weather")!.render({ w: 1, h: 1, settings: {} })}</>,
}));
vi.mock("@/lib/weather/atmosphereStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather/atmosphereStore")>()),
  useAtmosphere: () => ({ cityId: h.cityId, weatherEffects: false, aurora: false, backdropUrl: null }),
}));
vi.mock("@/hooks/useWeather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useWeather")>()),
  useWeather: () => ({ data: undefined, isError: h.cityId !== null }),
}));

const { default: HomePage } = await import("./HomePage");

beforeEach(() => localStorage.clear());

it("asks for a city when none was picked", () => {
  h.cityId = null;
  render(<HomePage />);
  expect(screen.getByText("Pick your city")).toBeInTheDocument();
});

it("says so when the weather cannot load", () => {
  h.cityId = "on-143";
  render(<HomePage />);
  expect(screen.getByText("Weather is unavailable")).toBeInTheDocument();
});
