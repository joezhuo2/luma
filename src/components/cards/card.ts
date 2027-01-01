import { createContext, useContext, type ReactNode } from "react";
import type { CardSize, CardSpec, CardValues } from "@/lib/cards/cardLayout";
import { toHsv } from "@/lib/settings/hsv";

export type CardField = { key: string; label: string; when?: (size: CardSize) => boolean } & (
  | { type: "number"; min: number; max: number; default: number }
  | { type: "switch"; default: boolean }
  | { type: "choice"; options: readonly { id: string; label: string }[]; default: string }
);

export interface CardProps {
  w: number;
  h: number;
  settings: CardValues;
}

export interface CardDef extends CardSpec {
  label: string;
  settings?: readonly CardField[];
  pinnable?: boolean;
  pinSize?: CardSize;
  onOpen?: () => void;
  render: (props: CardProps) => ReactNode;
}

export interface CardInfo {
  label: string;
  title: string;
  attempt?: number;
  onOpen?: () => void;
}

export const TITLE_MAX = 40;

export const CardContext = createContext<CardInfo>({ label: "", title: "" });
export const useCard = () => useContext(CardContext);

const accepts = (field: CardField, value: unknown) =>
  field.type === "switch"
    ? typeof value === "boolean"
    : field.type === "number"
      ? Number.isInteger(value) && (value as number) >= field.min && (value as number) <= field.max
      : field.options.some((o) => o.id === value);

export const cardSettings = (fields: readonly CardField[] = [], saved: CardValues = {}): CardValues =>
  Object.fromEntries(fields.map((f) => [f.key, accepts(f, saved[f.key]) ? saved[f.key] : f.default]));

export const cardTitle = (label: string, saved?: CardValues) => (typeof saved?.title === "string" && saved.title.trim().slice(0, TITLE_MAX)) || label;

export function cardAccent(saved?: CardValues): { color: string; hsl: string } | null {
  const color = saved?.accent;
  const hsv = typeof color === "string" ? toHsv(color) : null;
  if (!hsv) return null;
  const light = hsv.v * (1 - hsv.s / 2);
  const room = Math.min(light, 1 - light);
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  return { color: color as string, hsl: `${Math.round(hsv.h)} ${percent(room ? (hsv.v - light) / room : 0)} ${percent(light)}` };
}
