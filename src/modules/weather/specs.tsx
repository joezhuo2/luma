import type { ComponentType } from "react";
import type { CardDef, CardField, CardProps } from "@/components/cards/card";
import type { ChartData } from "@/components/charts/data";
import type { CardSize } from "@/lib/cards/cardLayout";
import { chartField } from "@/lib/charts/chartField";

const big = ({ w, h }: CardSize) => w * h > 1;
const tall = ({ h }: CardSize) => h > 1;
const HOURLY: ChartData = { kind: "time", keys: ["1 PM", "2 PM", "3 PM"], series: [{ id: "a", name: "", color: "", values: [1, 2, 3] }] };

const part = (key: string, label: string, when?: CardField["when"]): CardField => ({ key, type: "switch", label, default: true, when });
const hours = (value: number, label = "Hours", when?: CardField["when"]): CardField => ({ key: "hours", type: "number", label, min: 4, max: 24, default: value, when });
const style = (when?: CardField["when"], fallback: "bars" | "line" = "bars") => chartField(HOURLY, fallback, { key: "style", label: "Chart style", when });

const SPECS = {
  now: {
    label: "Right now",
    defaultSize: { w: 3, h: 1 },
    settings: [part("normals", "Normal high and low"), part("stats", "Wind, humidity, sun and more", big)],
  },
  hourly: {
    label: "Hourly forecast",
    defaultSize: { w: 3, h: 2 },
    settings: [hours(24, "Most hours"), part("feels", "Feels like"), part("rain", "Chance of precipitation"), part("wind", "Wind")],
  },
  precipitation: { label: "Chance of precipitation", defaultSize: { w: 3, h: 1 }, settings: [style(), hours(12)] },
  forecast: {
    label: "Extended forecast",
    defaultSize: { w: 3, h: 2 },
    settings: [
      { key: "days", type: "number", label: "Most days", min: 1, max: 7, default: 7 },
      part("details", "Wind, UV and humidity", ({ w }) => w === 3),
      part("night", "Night conditions", ({ h }) => h > 2),
    ],
  },
  air: {
    label: "Air quality",
    defaultSize: { w: 2, h: 1 },
    settings: [part("station", "Station", big), part("chart", "Next 24 hours", tall), style(tall, "line")],
  },
  uv: { label: "UV index", defaultSize: { w: 1, h: 1 }, settings: [part("chart", "UV by hour", tall), style(tall, "line")] },
  sun: { label: "Sun & Moon", defaultSize: { w: 2, h: 1 }, settings: [part("daylight", "Daylight left", big)] },
  wind: { label: "Wind details", defaultSize: { w: 1, h: 1 }, settings: [part("chart", "Wind by hour", big), style(big, "line"), hours(12, "Hours", big)] },
} satisfies Record<string, Omit<CardDef, "id" | "render" | "pinnable">>;

export type WeatherCardId = keyof typeof SPECS;

export const weatherCards = (parts: Record<WeatherCardId, ComponentType<CardProps>>): CardDef[] =>
  (Object.keys(SPECS) as WeatherCardId[]).map((id) => {
    const Part = parts[id];
    return { ...(SPECS[id] as Omit<CardDef, "id" | "render">), id, pinnable: true, render: (props) => <Part {...props} /> };
  });
