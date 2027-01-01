import { apiRequest } from "@/lib/data/apiRequest";
import type { BankAccount, BankTransaction } from "@/lib/finance/bank";

export interface BankStatus {
  configured: boolean;
  banks: { id: string; institution: string; needsLogin: boolean }[];
}

export interface BankBatch {
  id: string;
  institution: string;
  accounts?: BankAccount[];
  transactions?: BankTransaction[];
  removed?: string[];
  cursor?: string;
  ready?: boolean;
  error?: string;
}

const post = <T,>(route: string, body: unknown = {}) =>
  apiRequest<T>(`/api/plaid${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, "Bank sync error");

export const fetchBankStatus = () => apiRequest<BankStatus>("/api/plaid/status", undefined, "Bank sync error");
export const startBankLink = (itemId?: string) => post<{ url: string; linkToken: string }>("/link", { itemId });
export const finishBankLink = (linkToken: string, itemId?: string) => post<{ state: "waiting" | "connected" | "closed" }>("/link/finish", { linkToken, itemId });
export const pullBanks = () => post<{ banks: BankBatch[] }>("/sync");
export const commitBank = (itemId: string, cursor: string) => post<{ ok: true }>("/commit", { itemId, cursor });
export const disconnectBank = (itemId: string) => post<{ ok: true; revoked: boolean }>("/disconnect", { itemId });
