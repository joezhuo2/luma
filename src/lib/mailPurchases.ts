import type { MailItem, MailTransfer } from "@/lib/mail";
import { subscriptionKey, type Subscription } from "@/lib/subscriptions";
import { addDays, toLocalDateStr } from "@/lib/utils";

const INVESTMENT_SENDER =
  /wealthsimple|questrade|interactive\s?brokers|ibkr|robinhood|fidelity|schwab|vanguard|e-?trade|coinbase|kraken|binance|webull|moomoo|qtrade|disnat|direct\s?investing|investorline|newton\.co|shakepay/i;
const INVESTMENT_SUBJECT = /\b(order (has been )?(filled|executed)|(buy|sell|limit|market) order|dividend|funds have been converted|trade confirmation)\b/i;

export const isInvestmentMail = (item: Pick<MailItem, "from" | "fromAddress" | "subject">) =>
  INVESTMENT_SENDER.test(`${item.from} ${item.fromAddress}`) || INVESTMENT_SUBJECT.test(item.subject);

// shortcut: amounts are read as dot-decimal and logged as-is whatever the currency, add conversion if foreign orders show up
export function parseAmount(text: string | undefined): number | null {
  const match = text?.replace(/,/g, "").match(/\d+(?:\.\d{1,2})?/);
  const value = match ? Number(match[0]) : NaN;
  return value > 0 ? value : null;
}

const detail = (item: MailItem, label: string) => item.details?.find((d) => d.label === label)?.value;

export const mailSourceId = (item: Pick<MailItem, "id">) => `mail:${item.id}`;

export function purchaseSourceId(item: MailItem): string {
  const order = detail(item, "Order number");
  return order ? `order:${(item.fromAddress.split("@")[1] ?? item.from).toLowerCase()}:${order.toLowerCase()}` : mailSourceId(item);
}

const NEAR_DAYS = [-3, -2, -1, 0, 1, 2, 3];
const renewalSourceId = (key: string, date: string) => `renewal:${key}:${date}`;
const renewalLogged = (known: ReadonlySet<string>, key: string, date: string) => NEAR_DAYS.some((d) => known.has(renewalSourceId(key, addDays(date, d))));

export interface MailPurchase {
  sourceId: string;
  name: string;
  amount: number;
  date: string;
}

export function mailPurchases(items: MailItem[], known: ReadonlySet<string>): MailPurchase[] {
  const found = new Map<string, MailPurchase>();
  for (const item of items) {
    if (item.category !== "order" || isInvestmentMail(item) || detail(item, "Status") === "Refunded") continue;
    const amount = parseAmount(detail(item, "Total") ?? item.amount);
    const sourceId = purchaseSourceId(item);
    if (amount === null || known.has(sourceId) || known.has(mailSourceId(item))) continue;
    const date = toLocalDateStr(new Date(item.receivedAt));
    if (item.subscription && renewalLogged(known, subscriptionKey(item.subscription.service), date)) continue;
    const earlier = found.get(sourceId);
    if (!earlier || date < earlier.date) found.set(sourceId, { sourceId, name: (detail(item, "Merchant") ?? (item.from.trim() || item.subject.trim())).slice(0, 120), amount, date });
  }
  return [...found.values()];
}

export function subscriptionCharge(s: Subscription, known: ReadonlySet<string>, today: string): (MailPurchase & { logged: boolean }) | null {
  const amount = parseAmount(s.item.subscription?.price ?? s.price);
  if (amount === null) return null;
  const received = toLocalDateStr(new Date(s.item.receivedAt));
  const day = s.item.category === "order" ? received : (s.item.subscription?.date ?? received);
  const sourceId = s.item.category === "subscription" ? renewalSourceId(s.key, day) : purchaseSourceId(s.item);
  const logged = known.has(sourceId) || known.has(mailSourceId(s.item)) || renewalLogged(known, s.key, day);
  return { sourceId, name: s.service.slice(0, 120), amount, date: day < today ? day : today, logged };
}

export interface MailTransferEntry extends MailPurchase {
  type: MailTransfer["type"];
  currency?: MailTransfer["currency"];
}

const isWithdrawal = (t: MailTransfer) => !!t.withdrawal || t.name.startsWith("Withdrawal from ");

const repeatsTransfer = (t: MailTransfer, all: MailTransfer[]) =>
  isWithdrawal(t) &&
  all.some((o) => !isWithdrawal(o) && o.type === "expense" && o.amount === t.amount && Math.abs(Date.parse(o.receivedAt) - Date.parse(t.receivedAt)) < 86_400_000);

export function mailTransfers(transfers: MailTransfer[], known: ReadonlySet<string>): MailTransferEntry[] {
  return transfers
    .filter((t) => !INVESTMENT_SENDER.test(t.name) && !known.has(mailSourceId(t)) && !repeatsTransfer(t, transfers))
    .map((t) => ({ sourceId: mailSourceId(t), name: t.name.slice(0, 120), amount: t.amount, date: toLocalDateStr(new Date(t.receivedAt)), type: t.type, currency: t.currency }));
}

export interface MailBill {
  sourceId: string;
  name: string;
  amount: number | null;
  dueDate: string;
  url: string;
}

export function upcomingBills(items: MailItem[], known: ReadonlySet<string>): MailBill[] {
  return items
    .filter((i) => i.category === "bill" && i.dueDate && !isInvestmentMail(i) && !known.has(mailSourceId(i)))
    .map((i) => ({ sourceId: mailSourceId(i), name: (i.from.trim() || i.subject.trim()).slice(0, 120), amount: parseAmount(i.amount), dueDate: i.dueDate!, url: i.url }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function billAlerts(bills: MailBill[], today: string, tomorrow: string) {
  return bills
    .filter((b) => b.dueDate === today || b.dueDate === tomorrow)
    .map((b) => ({
      key: `bill-due:${b.sourceId}:${b.dueDate === today ? "today" : "tomorrow"}`,
      title: `${b.name} bill due ${b.dueDate === today ? "today" : "tomorrow"}`,
      body: b.amount === null ? "Open The Vault to log it once it is paid." : `$${b.amount.toFixed(2)} is due. Log it in The Vault once it is paid.`,
    }));
}
