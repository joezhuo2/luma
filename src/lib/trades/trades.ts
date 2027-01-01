import { apiRequest } from "@/lib/data/apiRequest";
import type { MissedTrade, OptionContract, TradeCurrency, TradeEvent, TradeJournal, TradesData } from "./tradeTypes";

export type * from "./tradeTypes";

export type MissedTradeInput = Omit<MissedTrade, "id" | "updatedAt">;

const request = <T,>(url: string, init?: RequestInit) => apiRequest<T>(url, init, "Trades API error");

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

const eventUrl = (id: string) => `/api/trades/events/${encodeURIComponent(id)}`;

export const fetchTrades = () => request<TradesData>("/api/trades");

export const syncTrades = () => request<TradesData>("/api/trades/sync", { method: "POST" });

export const addTradeEvent = (body: Omit<TradeEvent, "id" | "source">) => request<TradesData>("/api/trades/events", send("POST", body));

export const updateTradeEvent = (event: TradeEvent) => request<TradesData>(eventUrl(event.id), send("PUT", event));

export const deleteTradeEvent = (id: string) => request<TradesData>(eventUrl(id), { method: "DELETE" });

export const saveTradeJournal = (positionId: string, journal: Omit<TradeJournal, "updatedAt">) =>
  request<TradesData>(`/api/trades/journal/${encodeURIComponent(positionId)}`, send("PUT", journal));

const missedUrl = (id: string) => `/api/trades/missed/${encodeURIComponent(id)}`;

export const addMissedTrade = (body: MissedTradeInput) => request<TradesData>("/api/trades/missed", send("POST", body));

export const updateMissedTrade = ({ id, ...body }: MissedTradeInput & { id: string }) => request<TradesData>(missedUrl(id), send("PUT", body));

export const deleteMissedTrade = (id: string) => request<TradesData>(missedUrl(id), { method: "DELETE" });

export const saveSector = ({ symbol, sector }: { symbol: string; sector: string }) =>
  request<TradesData>(`/api/trades/sectors/${encodeURIComponent(symbol)}`, send("PUT", { sector }));

export const importTradesCsv = (csv: string) =>
  request<TradesData & { imported: number; dividends_imported: number; skipped: number }>("/api/trades/import", send("POST", { csv }));

const CURRENCY_PREFIX: Record<TradeCurrency, string> = { USD: "US$", CAD: "C$" };

export function formatMoney(value: number, currency: TradeCurrency, signed = false): string {
  const amount = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = value < 0 && amount !== "0.00" ? "-" : signed && value > 0 && amount !== "0.00" ? "+" : "";
  return `${sign}${CURRENCY_PREFIX[currency]}${amount}`;
}

export function formatPct(value: number, signed = false): string {
  const text = value.toFixed(1);
  return `${signed && value > 0 && text !== "0.0" ? "+" : ""}${text === "-0.0" ? "0.0" : text}%`;
}

export function instrumentLabel(item: { symbol: string; option?: OptionContract }): string {
  if (!item.option) return item.symbol;
  const { strike, right, expiry } = item.option;
  const date = new Date(`${expiry}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const strikeText = strike.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${item.symbol} $${strikeText} ${right === "call" ? "Call" : "Put"} · ${date}`;
}
