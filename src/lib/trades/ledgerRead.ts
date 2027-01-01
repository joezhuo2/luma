import { readMark, useReadMark } from "../mail/readMark";
import type { TradeEvent } from "./trades";

export const LEDGER_READ_KEY = "luna-ledger-read";

export const ledgerRead = readMark(LEDGER_READ_KEY);

export const useReadAt = (): number => useReadMark(ledgerRead);

export const readCutoff = (at: number, now = Date.now()): number => at || new Date(now).setHours(0, 0, 0, 0) - 1;

export const isUnreadFill = (e: TradeEvent, cutoff: number): boolean => (e.status === "filled" || e.status === "partial") && Date.parse(e.time) > cutoff;
