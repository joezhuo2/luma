import type { MailItem, MailTransfer } from "@/lib/mail";
import type { Subscription } from "@/lib/subscriptions";
import { addDays, toLocalDateStr } from "@/lib/utils";

const INVESTMENT_SENDER =
  /wealthsimple|questrade|interactive\s?brokers|ibkr|robinhood|fidelity|schwab|vanguard|e-?trade|coinbase|kraken|binance|webull|moomoo|qtrade|disnat|direct\s?investing|investorline|newton\.co|shakepay/i;
const INVESTMENT_SUBJECT = /\b(order (has been )?(filled|executed)|(buy|sell|limit|market) order|dividend|funds have been converted|trade confirmation)\b/i;

export const isInvestmentMail = (item: Pick<MailItem, "from" | "fromAddress" | "subject">) =>
  INVESTMENT_SENDER.test(`${item.from} ${item.fromAddress}`) || INVESTMENT_SUBJECT.test(item.subject);

// shortcut: amounts are logged as-is whatever the currency, add conversion if foreign orders show up
export function parseAmount(text: string | undefined): number | null {
  const digits = text?.match(/\d(?:[\d.,]*\d)?/)?.[0] ?? "";
  const [, whole, decimals = ""] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(digits)!;
  const value = digits ? Number(`${whole.replace(/[.,]/g, "")}.${decimals}`) : NaN;
  return value > 0 ? value : null;
}

const detail = (item: MailItem, label: string) => item.details?.find((d) => d.label === label)?.value;

export const mailSourceId = (item: Pick<MailItem, "id">) => `mail:${item.id}`;

export function purchaseSourceId(item: MailItem): string {
  const order = detail(item, "Order number");
  return order ? `order:${(item.fromAddress.split("@")[1] ?? item.from).toLowerCase()}:${order.toLowerCase()}` : mailSourceId(item);
}

const NEAR_DAYS = 3;
const TAX_RATES = [0.05, 0.11, 0.12, 0.13, 0.14, 0.14975, 0.15];
const LOG_AHEAD_DAYS = 7;
const PAID = /^paid:([^:]+):(\d+):(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}):(.+)$/;
const PAYEE_NOISE = /\s*[-|,:]?\s*\b(?:billing|support|payments?|receipts?|invoices?|subscriptions?|memberships?|accounts?|notifications?|team|customer (?:service|care)|no-?reply|inc\.?|ltd\.?|llc)(?:\s.*)?$/i;

const cents = (amount: number) => Math.round(amount * 100);
const payeeKey = (name: string) => (name.trim().replace(PAYEE_NOISE, "") || name.trim()).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const receivedDay = (item: MailItem) => toLocalDateStr(new Date(item.receivedAt));
const payeesOf = (item: MailItem) =>
  [item.subscription?.service, detail(item, "Merchant"), item.from].flatMap((n) => (n && payeeKey(n) ? [payeeKey(n)] : []));
const sellerOf = (item: MailItem) => payeeKey(item.from);
const isUnnamed = (item: MailItem) => !item.subscription || payeeKey(item.subscription.service) === sellerOf(item);
const isRefund = (item: MailItem) => detail(item, "Status") === "Refunded";

interface Payment {
  payee: string;
  cents: number;
  paidOn: string;
  due: string;
  mailId: string;
  seller?: string;
}

interface Billed {
  payees: string[];
  unnamed: boolean;
}

const isBilledBy = (mail: Billed, payee: string, seller?: string) => mail.payees.includes(payee) || (mail.unnamed && !!seller && mail.payees.includes(seller));

export const isHandLogged = (sourceId?: string | null) => !!sourceId?.startsWith("paid:");

export const paymentSourceId = (name: string, amount: number, paidOn: string, due: string, mailId: string) =>
  `paid:${encodeURIComponent(payeeKey(name) || "unknown")}:${cents(amount)}:${paidOn}:${due}:${mailId}`;

function payments(known: ReadonlySet<string>, items: MailItem[]): Payment[] {
  const sellers = new Map(items.map((i) => [i.id, sellerOf(i)]));
  const out: Payment[] = [];
  for (const id of known) {
    const m = PAID.exec(id);
    if (m) out.push({ payee: decodeURIComponent(m[1]), cents: Number(m[2]), paidOn: m[3], due: m[4], mailId: m[5], seller: sellers.get(m[5]) });
  }
  return out.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.mailId.localeCompare(b.mailId));
}

export interface MailPurchase {
  sourceId: string;
  name: string;
  amount: number;
  date: string;
}

interface Receipt extends MailPurchase, Billed {
  renews: boolean;
  taken: boolean;
  receivedAt: string;
}

function receipts(items: MailItem[], known: ReadonlySet<string>): Receipt[] {
  const found = new Map<string, Receipt>();
  for (const item of items) {
    if (item.category !== "order" || isInvestmentMail(item) || isRefund(item)) continue;
    const amount = parseAmount(detail(item, "Total") ?? item.amount);
    if (amount === null) continue;
    const orderId = purchaseSourceId(item);
    const own = mailSourceId(item);
    const sourceId = !known.has(orderId) && known.has(own) ? own : orderId;
    const date = receivedDay(item);
    const earlier = found.get(sourceId);
    if (earlier && date >= earlier.date) continue;
    const name = (detail(item, "Merchant") ?? (item.from.trim() || item.subject.trim())).slice(0, 120);
    found.set(sourceId, { sourceId, name, amount, date, payees: payeesOf(item), unnamed: isUnnamed(item), renews: !!item.subscription, taken: known.has(sourceId), receivedAt: item.receivedAt });
  }
  return [...found.values()];
}

const isTaxed = (net: number, gross: number) => TAX_RATES.some((rate) => Math.abs(gross - net * (1 + rate)) <= 1);
const paysExactly = (paid: number, receipt: Receipt) => cents(receipt.amount) === paid;
const paysWithTax = (paid: number, receipt: Receipt) => receipt.renews && isTaxed(paid, cents(receipt.amount));

function claimed(list: Receipt[], known: ReadonlySet<string>, items: MailItem[]): Set<Receipt> {
  const used = new Set<Receipt>();
  let open = payments(known, items);
  for (const pays of [paysExactly, paysWithTax]) {
    open = open.filter((p) => {
      const away = (r: Receipt) => Math.min(daysBetween(r.date, p.paidOn), daysBetween(r.date, p.due));
      const [match] = list
        .filter((r) => !r.taken && !used.has(r) && isBilledBy(r, p.payee, p.seller) && pays(p.cents, r) && away(r) <= NEAR_DAYS)
        .sort((a, b) => away(a) - away(b) || a.receivedAt.localeCompare(b.receivedAt));
      if (match) used.add(match);
      return !match;
    });
  }
  return used;
}

export function mailPurchases(items: MailItem[], known: ReadonlySet<string>): MailPurchase[] {
  const list = receipts(items, known);
  const paid = claimed(list, known, items);
  return list.filter((r) => !r.taken && !paid.has(r)).map(({ sourceId, name, amount, date }) => ({ sourceId, name, amount, date }));
}

export function subscriptionCharge(s: Subscription, items: MailItem[], known: ReadonlySet<string>, today: string): (MailPurchase & { logged: boolean }) | null {
  const { item } = s;
  const list = receipts(items, known);
  const isReceipt = item.category === "order" && !item.kept;
  const receipt = isReceipt ? list.find((r) => r.sourceId === purchaseSourceId(item) || r.sourceId === mailSourceId(item)) : undefined;
  const amount = receipt?.amount ?? parseAmount(item.subscription?.price ?? s.price);
  if (amount === null || (isReceipt && isRefund(item))) return null;
  if (item.kept && (!s.next || s.next > addDays(today, LOG_AHEAD_DAYS))) return null;
  const day = item.kept ? s.next! : item.category === "order" ? receivedDay(item) : (item.dueDate ?? item.subscription?.date ?? receivedDay(item));
  const date = day < today ? day : today;
  const sourceId = isReceipt ? purchaseSourceId(item) : paymentSourceId(s.service, amount, date, day, item.id);
  const payee = payeeKey(s.service);
  const paid = claimed(list, known, items);
  const logged =
    known.has(sourceId) ||
    (!item.kept && known.has(mailSourceId(item))) ||
    payments(known, items).some((p) => (!item.kept && p.mailId === item.id) || (p.payee === payee && Math.min(daysBetween(p.due, day), daysBetween(p.paidOn, day)) <= NEAR_DAYS)) ||
    (!isReceipt && list.some((r) => !paid.has(r) && isBilledBy(r, payee, sellerOf(item)) && (paysExactly(cents(amount), r) || paysWithTax(cents(amount), r)) && daysBetween(r.date, day) <= NEAR_DAYS));
  return { sourceId, name: s.service.slice(0, 120), amount, date, logged };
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
  mailId: string;
  name: string;
  amount: number | null;
  dueDate: string;
  url: string;
}

export function upcomingBills(items: MailItem[], known: ReadonlySet<string>): MailBill[] {
  const paid = payments(known, items);
  const renewals = new Set(items.filter((i) => i.subscription).map((i) => i.id));
  const isLogged = (i: MailItem) => {
    const amount = parseAmount(i.amount);
    const due = amount === null ? null : cents(amount);
    return paid.some(
      (p) =>
        p.mailId === i.id ||
        ((renewals.has(i.id) || renewals.has(p.mailId)) &&
          isBilledBy({ payees: payeesOf(i), unnamed: isUnnamed(i) }, p.payee, p.seller) &&
          daysBetween(p.due, i.dueDate!) <= NEAR_DAYS &&
          (due === null || due === p.cents || isTaxed(p.cents, due) || isTaxed(due, p.cents))),
    );
  };
  const list = receipts(items, known);
  const used = claimed(list, known, items);
  return items
    .filter((i) => i.category === "bill" && i.dueDate && !isInvestmentMail(i) && !known.has(mailSourceId(i)) && !isLogged(i))
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
    .filter((i) => {
      const amount = parseAmount(i.amount);
      if (amount === null) return true;
      const receipt = list.find((r) => !used.has(r) && isBilledBy(r, payeeKey(i.subscription?.service ?? i.from), sellerOf(i)) && paysExactly(cents(amount), r) && r.receivedAt > i.receivedAt && daysBetween(r.date, i.dueDate!) <= NEAR_DAYS);
      if (receipt) used.add(receipt);
      return !receipt;
    })
    .map((i) => ({ sourceId: mailSourceId(i), mailId: i.id, name: (i.subscription?.service.trim() || i.from.trim() || i.subject.trim()).slice(0, 120), amount: parseAmount(i.amount), dueDate: i.dueDate!, url: i.url }));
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
