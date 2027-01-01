import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CardContext, cardSettings } from "@/components/cards/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { WeatherData } from "@/hooks/useWeather";
import { arrange, overlaps, readingOrder, type CardValues } from "@/lib/cards/cardLayout";
import cards from "./cards";

const h = vi.hoisted(() => ({ cityId: "on-143" as string | null, data: undefined as WeatherData | undefined, error: null as Error | null, cols: 3 }));
vi.mock("@/components/cards/useColumns", () => ({ useColumns: () => h.cols }));
vi.mock("./WeatherPage", () => {
  throw new Error("a pinned card loaded the page");
});
vi.mock("@/lib/weather/atmosphereStore", async (original) => ({ ...(await original<object>()), useAtmosphere: () => ({ cityId: h.cityId }) }));
vi.mock("@/hooks/useWeather", async (original) => ({ ...(await original<object>()), useWeather: () => ({ data: h.data, error: h.error }) }));

const at = (hour: number) => new Date(2026, 9, 14, hour).toISOString();
const weather = {
  cityName: "Toronto",
  cityId: "on-143",
  lat: null,
  lon: null,
  current: { temperature: 12, condition: "Cloudy", iconCode: 3, windSpeed: 20, windGust: null, windDirection: "NW", humidity: 60, pressure: 101, dewpoint: 5, windChill: null },
  forecasts: [],
  dailyForecasts: Array.from({ length: 7 }, (_, i) => ({ dayName: `Day ${i + 1}`, high: 10, low: 2, dayCondition: "Sunny", nightCondition: "Clear", dayIcon: 0, nightIcon: 30, dayWindSummary: "", dayPrecipitation: null, nightPrecipitation: null, dayHumidity: 0, dayUv: null })),
  hourly: Array.from({ length: 24 }, (_, i) => ({ timestamp: at(i), temperature: i, condition: "Cloudy", iconCode: 3, windChill: null, windSpeed: 5, windDirection: "N", lop: i === 3 ? 40 : 0 })),
  sunTimes: { sunrise: at(7), sunset: at(18) },
  regionalNormals: { high: 14, low: 6 },
  warnings: [],
  lastUpdated: at(9),
} as unknown as WeatherData;

const onOpen = vi.fn();
const show = (id: string, w: number, height: number, saved: CardValues = {}) => {
  const card = cards.find((c) => c.id === id)!;
  return render(
    <TooltipProvider>
      <CardContext.Provider value={{ label: card.label, title: card.label, onOpen }}>{card.render({ w, h: height, settings: cardSettings(card.settings, saved) })}</CardContext.Provider>
    </TooltipProvider>,
  );
};

beforeAll(async () => {
  await import("./WeatherCards");
  await import("./AirSunCards");
}, 60_000);

beforeEach(() => {
  Object.assign(h, { cityId: "on-143", data: weather, error: null, cols: 3 });
  onOpen.mockClear();
});

describe("The Atmosphere's cards", () => {
  it("start in today's order without an overlap", () => {
    const placed = arrange({ cards: {}, hidden: [], settings: {} }, cards);
    const rects = Object.values(placed);
    expect(readingOrder(placed)).toEqual(["now", "hourly", "precipitation", "forecast", "air", "uv", "sun", "wind"]);
    expect(rects.some((a, i) => rects.some((b, j) => j > i && overlaps(a, b)))).toBe(false);
  });

  it("show the temperature when small and every reading at the default size", async () => {
    const small = show("now", 1, 1);
    expect(await screen.findByText("12°")).toBeInTheDocument();
    expect(screen.queryByText("Humidity")).toBeNull();
    small.unmount();
    show("now", 3, 1);
    await screen.findByText("12°");
    for (const label of ["Wind", "Gusts", "Humidity", "Pressure", "Dewpoint", "Sunrise", "Sunset", "Moon"]) expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("list as many hours and days as fit", async () => {
    const small = show("hourly", 1, 1);
    expect(await screen.findAllByRole("group")).toHaveLength(4);
    small.unmount();
    const large = show("hourly", 3, 2);
    expect(await screen.findAllByRole("group")).toHaveLength(24);
    large.unmount();
    const days = show("forecast", 3, 2);
    expect(await screen.findAllByRole("listitem")).toHaveLength(7);
    days.unmount();
    show("forecast", 1, 1);
    expect((await screen.findAllByRole("listitem")).length).toBeLessThan(7);
  });

  it("keep every reading and hour in a narrow window", async () => {
    h.cols = 1;
    const now = show("now", 1, 1);
    await screen.findByText("12°");
    for (const label of ["Humidity", "Dewpoint", "Sunset", "Moon"]) expect(screen.getByText(label)).toBeInTheDocument();
    now.unmount();
    const hourly = show("hourly", 1, 2);
    expect(await screen.findAllByRole("group")).toHaveLength(24);
    hourly.unmount();
    show("sun", 1, 1);
    expect(await screen.findByText("Day Length")).toBeInTheDocument();
    expect(await screen.findByRole("progressbar")).toBeInTheDocument();
  });

  it("open the page when pinned, and say why they are empty", async () => {
    const first = show("precipitation", 2, 1);
    expect(await screen.findByText("40%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Chance of precipitation" }));
    expect(onOpen).toHaveBeenCalled();
    first.unmount();
    Object.assign(h, { data: undefined, error: new Error("offline") });
    const second = show("wind", 1, 1);
    expect(await screen.findByText(/Weather is unavailable/)).toBeInTheDocument();
    second.unmount();
    h.cityId = null;
    show("sun", 1, 1);
    expect(await screen.findByText(/Pick your city/)).toBeInTheDocument();
  });
});
