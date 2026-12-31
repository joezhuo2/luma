import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import type { AiChoice } from "@/lib/ai";
import { apiRequest } from "@/lib/apiRequest";
import { addDays, toLocalDateStr } from "@/lib/utils";

export type MailProvider = "google" | "microsoft";
export type MailCategory = "bill" | "job" | "order" | "security" | "subscription";
export type SubscriptionPeriod = "week" | "month" | "quarter" | "year";

export interface MailSubscription {
  kind: "renewal" | "trial" | "price" | "receipt" | "ended";
  service: string;
  price?: string;
  oldPrice?: string;
  period?: SubscriptionPeriod;
  date?: string;
}

export type JobStatus = "applied" | "interview" | "offer" | "rejected" | "update";
export type OrderStatus = "ordered" | "shipped" | "out" | "delivered";

export interface MailAccount {
  id: string;
  provider: MailProvider;
  email: string;
}

export interface MailStatus {
  providers: Record<MailProvider, { configured: boolean }>;
  ai: { provider: AiChoice; model: string; keyOverride: boolean; configured: boolean };
  cache: MailCacheSettings;
  accounts: MailAccount[];
}

export interface MailCacheSettings {
  fetchDays: number;
  retainDays: number;
}

export function mailTask(item: Pick<MailItem, "subject" | "from" | "url" | "dueDate">, categoryId: string, today: string) {
  const due = item.dueDate && item.dueDate >= today ? item.dueDate : today;
  return {
    name: (item.subject.trim() || `Email from ${item.from}`).slice(0, 200),
    startDate: today,
    startTime: "",
    endDate: due,
    endTime: "",
    priority: "medium" as const,
    categoryId,
    completed: false,
    notes: `From ${item.from}\n${item.url}`,
  };
}

export interface MailItem {
  id: string;
  accountId: string;
  provider: MailProvider;
  account: string;
  category: MailCategory;
  confident: boolean;
  classifiedBy: "rules" | "ai";
  from: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  url: string;
  amount?: string;
  dueDate?: string;
  company?: string;
  jobStatus?: JobStatus;
  deliveryDate?: string;
  orderStatus?: OrderStatus;
  subscription?: MailSubscription;
  details?: { label: string; value: string }[];
  kept?: true;
}

export interface MailTransfer {
  id: string;
  name: string;
  amount: number;
  type: "income" | "expense";
  receivedAt: string;
  currency?: "USD";
  withdrawal?: boolean;
}

export interface MailDigest {
  generatedAt: string;
  items: MailItem[];
  transfers: MailTransfer[];
  subscriptions: MailItem[];
  errors: { accountId: string; account: string; message: string; expired?: boolean }[];
}

export type MailListItem = Pick<MailItem, "id" | "accountId" | "account" | "provider" | "from" | "fromAddress" | "subject" | "snippet" | "receivedAt" | "url">;

export const PROVIDER_LABEL: Record<MailProvider, string> = { google: "Gmail", microsoft: "Outlook" };

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  update: "Update",
};

const DAY_MS = 86_400_000;

const request = <T,>(url: string, init?: RequestInit) => apiRequest<T>(url, init, "Mail API error");

const CONNECTED_KEY = "luna:mail-connected";

export function mailWasConnected(): boolean {
  try {
    return localStorage.getItem(CONNECTED_KEY) === "1";
  } catch {
    return false;
  }
}

export async function fetchMailStatus(): Promise<MailStatus> {
  const status = await request<MailStatus>("/api/mail/status");
  try {
    if (status.accounts.length) localStorage.setItem(CONNECTED_KEY, "1");
    else localStorage.removeItem(CONNECTED_KEY);
  } catch {
    // Storage blocked: the Home card just keeps checking.
  }
  return status;
}

export const saveMailAi = (body: { provider?: AiChoice; model?: string; apiKey?: string | null }) =>
  request<MailStatus["ai"]>("/api/mail/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const saveMailCache = (body: Partial<MailCacheSettings>) =>
  request<MailCacheSettings>("/api/mail/cache", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const fetchMailDigest = (refresh = false) => request<MailDigest>(`/api/mail/digest${refresh ? "?refresh=1" : ""}`);

export type SubscriptionAction = "hide" | "remove" | "restore";
export const changeSubscription = (body: { key: string; action: SubscriptionAction }) =>
  request<Pick<MailDigest, "subscriptions">>("/api/mail/subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const fetchMailMessages = () => request<{ items: MailListItem[] }>("/api/mail/messages");

export const scanMailTransactions = () => request<Pick<MailDigest, "items" | "transfers" | "errors">>("/api/mail/transactions/scan", { method: "POST" });

export const startMailAuth =(provider: MailProvider) => request<{ url: string }>(`/api/mail/auth/start?provider=${provider}`);

export const disconnectMailAccount = (id: string) => request<{ ok: true }>(`/api/mail/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });

const newest = (a: MailItem, b: MailItem) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt);

export function newestFirst(items: MailItem[], category: MailCategory): MailItem[] {
  return items.filter((i) => i.category === category).sort(newest);
}

export function sortBills(items: MailItem[]): MailItem[] {
  const bills = items.filter((i) => i.category === "bill");
  const dated = bills.filter((i) => i.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) || newest(a, b));
  return [...dated, ...bills.filter((i) => !i.dueDate).sort(newest)];
}

export const jobCompany = (item: MailItem) => item.company || item.from;

export function latestJobs(items: MailItem[]): MailItem[] {
  const latest = new Map<string, MailItem>();
  for (const item of newestFirst(items, "job")) {
    const key = item.company ? item.company.toLowerCase() : item.id;
    if (!latest.has(key)) latest.set(key, item);
  }
  return [...latest.values()];
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = { ordered: "Ordered", shipped: "Shipped", out: "Out for delivery", delivered: "Delivered" };

export const isDelivery = (event: Pick<CalendarEvent, "id">) => event.id.startsWith("delivery:");

export function deliveries(items: MailItem[]): MailItem[] {
  const seen = new Set<string>();
  return newestFirst(items, "order").filter((i) => {
    const key = `${i.fromAddress}|${i.deliveryDate}`;
    if (!i.deliveryDate || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function deliveryEvents(items: MailItem[]): CalendarEvent[] {
  return deliveries(items).map((i) => ({
    id: `delivery:${i.id}`,
    calendarId: "",
    summary: `Delivery: ${i.from}`,
    description: i.subject,
    location: "",
    allDay: true,
    startDate: i.deliveryDate!,
    startTime: "",
    endDate: i.deliveryDate!,
    endTime: "",
    startISO: `${i.deliveryDate}T00:00:00`,
    endISO: `${i.deliveryDate}T23:59:59`,
    recurrence: null,
    recurringEventId: null,
    htmlLink: i.url,
  }));
}

export const JOB_STAGES =["applied", "interview", "offer", "rejected"] as const;
export type JobStage = (typeof JOB_STAGES)[number];
export const FOLLOW_UP_DAYS = 7;

export function jobPipeline(items: MailItem[]): Record<JobStage, MailItem[]> {
  const board: Record<JobStage, MailItem[]> = { applied: [], interview: [], offer: [], rejected: [] };
  const jobs = newestFirst(items, "job");
  for (const latest of latestJobs(items)) {
    const company = latest.company?.toLowerCase();
    const staged = company ? jobs.find((j) => j.company?.toLowerCase() === company && j.jobStatus && j.jobStatus !== "update") : latest;
    const status = staged?.jobStatus;
    board[status && status !== "update" ? status : "applied"].push(latest);
  }
  return board;
}

export const needsFollowUp = (item: MailItem, stage: JobStage, now: Date) =>
  (stage === "applied" || stage === "interview") && now.getTime() - Date.parse(item.receivedAt) >= FOLLOW_UP_DAYS * DAY_MS;

export function jobFollowUpAlerts(items: MailItem[], now: Date) {
  const board = jobPipeline(items);
  return (["applied", "interview"] as const).flatMap((stage) =>
    board[stage]
      .filter((j) => needsFollowUp(j, stage, now))
      .map((j) => ({
        key: `job-follow-up:${j.id}`,
        title: `Follow up with ${jobCompany(j)}`,
        body: `No reply in ${Math.floor((now.getTime() - Date.parse(j.receivedAt)) / DAY_MS)} days since "${j.subject}".`,
      })),
  );
}

const dueWithin = (item: MailItem, from: string, days: number) => !!item.dueDate && item.dueDate >= from && item.dueDate <= addDays(from, days);

export function mailSummary(items: MailItem[], now: Date) {
  const today = toLocalDateStr(now);
  const weekAgo = now.getTime() - 7 * DAY_MS;
  const recent = (category: MailCategory) => items.filter((i) => i.category === category && Date.parse(i.receivedAt) >= weekAgo).length;
  return {
    billsDue: items.filter((i) => i.category === "bill" && dueWithin(i, today, 7)).length,
    orders: recent("order"),
    security: recent("security"),
  };
}

export const isOverdue = (item: MailItem, today: string) => !!item.dueDate && item.dueDate < today;

export const formatDay = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function dueLabel(dueDate: string, today: string): string {
  if (dueDate < today) return `Overdue · ${formatDay(dueDate)}`;
  if (dueDate === today) return "Due today";
  if (dueDate === addDays(today, 1)) return "Due tomorrow";
  return `Due ${formatDay(dueDate)}`;
}

export function relativeDate(iso: string, now: Date): string {
  const mins = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)}h ago`;
  if (mins < 7 * 24 * 60) return `${Math.floor(mins / (24 * 60))}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function mailRecap(items: MailItem[], day: string): string[] | null {
  const onDay = (category: MailCategory) => items.filter((i) => i.category === category && toLocalDateStr(new Date(i.receivedAt)) === day);
  const bills = sortBills(items).filter((i) => dueWithin(i, day, 7));
  const jobs = latestJobs(onDay("job"));
  const orders = onDay("order").length;
  const security = onDay("security").length;
  const lines = [
    ...bills.map((b) => `- **Bill** ${b.from}${b.amount ? ` ${b.amount}` : ""}, due ${formatDay(b.dueDate!)}`),
    ...jobs.map((j) => `- **Job** ${jobCompany(j)}: ${JOB_STATUS_LABEL[j.jobStatus ?? "update"]}`),
    ...(orders ? [`- **Orders** ${orders} ${orders === 1 ? "email" : "emails"}`] : []),
    ...(security ? [`- **Security alerts** ${security}`] : []),
  ];
  return lines.length ? ["## Mail", "", ...lines] : null;
}
