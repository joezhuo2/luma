import { EXPIRED, isRevoked, LoginExpiredError } from "../calendar/errors";
import { classify } from "./classify";
import { extractOrderDetails } from "./details";
import type { FetchedMessage, MailAccountError, MailDigest, MailItem, MailTransfer, StoredAccount } from "./types";
import { errorText } from "../../src/lib/values";

const DAY_MS = 86_400_000;
const INTERAC = /@payments\.interac\.ca$/i;
const PAYPAL = /[@.]paypal\.(?:com|ca)$/i;
const AMOUNT = String.raw`\$([\d,]+(?:\.\d{1,2})?)`;
const FORMS: { pattern: RegExp; type: MailTransfer["type"]; prefix: string }[] = [
  { pattern: new RegExp(String.raw`^you(?:'|’)ve received ${AMOUNT} from (.+?) and it has been (?:automatically )?deposited`, "i"), type: "income", prefix: "from" },
  { pattern: new RegExp(String.raw`^your ${AMOUNT} transfer to (.+?) has been (?:successfully )?deposited`, "i"), type: "expense", prefix: "to" },
  { pattern: new RegExp(String.raw`^the request for ${AMOUNT} transfer to (.+?) was (?:successfully )?deposited`, "i"), type: "expense", prefix: "to" },
];
const ACCEPTED = new RegExp(String.raw`^(.+?) has accepted your transfer of ${AMOUNT}`, "i");
const PAYPAL_SENT = new RegExp(String.raw`^(.+?) (?:has )?sent you (US|CA|C|AU)?${AMOUNT}(\s*USD)?`, "im");
const DESCRIPTION = /\b(?:description|details|merchant|payee|paid to)\s*:\s*([^\n]{2,80})/i;
const WITHDRAWAL = new RegExp(String.raw`\bwithdrawal from your (.{0,30}?)\s*account\b[\s\S]{0,40}?\bamount\s*:\s*${AMOUNT}(?:[\s\S]{0,40}?\bending in (\d+))?`, "i");

export const transferId = (accountId: string, messageId: string) => `${accountId}:${messageId}`;

export function parseTransfer(accountId: string, m: FetchedMessage): MailTransfer | null {
  const build = (name: string, raw: string, type: MailTransfer["type"], extra: Partial<MailTransfer> = {}): MailTransfer | null => {
    const amount = Number(raw.replace(/,/g, ""));
    return amount > 0 ? { id: transferId(accountId, m.messageId), name: name.replace(/\s+/g, " ").trim(), amount, type, receivedAt: m.receivedAt, ...extra } : null;
  };
  const text = m.text ?? m.snippet;
  if (PAYPAL.test(m.fromAddress)) {
    const sent = text.match(PAYPAL_SENT);
    return sent ? build(`PayPal from ${sent[1]}`, sent[3], "income", sent[2] === "US" || sent[4] ? { currency: "USD" } : {}) : null;
  }
  if (!INTERAC.test(m.fromAddress)) {
    const w = text.match(WITHDRAWAL);
    if (!w) return null;
    const description = text.match(DESCRIPTION)?.[1].trim();
    return build(description || `${w[1].trim() || "Bank"} withdrawal`, w[2], "expense", { withdrawal: true });
  }
  const subject = m.subject.replace(/^\s*interac e-transfer:\s*/i, "").trim();
  for (const { pattern, type, prefix } of FORMS) {
    const match = subject.match(pattern);
    if (match) return build(`e-Transfer ${prefix} ${match[2]}`, match[1], type);
  }
  const accepted = subject.match(ACCEPTED);
  return accepted ? build(`e-Transfer to ${accepted[1]}`, accepted[2], "expense") : null;
}

export function accountError(account: StoredAccount, err: unknown): MailAccountError {
  const message = errorText(err);
  const base = { accountId: account.id, account: account.email };
  if (!isRevoked(err)) return { ...base, message };
  return { ...base, expired: true, message: err instanceof LoginExpiredError ? message : EXPIRED };
}

export function toMailItem(account: StoredAccount, m: FetchedMessage): MailItem | null {
  const { category, confident, ...extras } = classify(m, new Date(m.receivedAt));
  if (!category) return null;
  return {
    id: transferId(account.id, m.messageId),
    accountId: account.id,
    provider: account.provider,
    account: account.email,
    category,
    confident,
    classifiedBy: "rules",
    from: m.from,
    fromAddress: m.fromAddress,
    subject: m.subject,
    snippet: m.snippet,
    receivedAt: m.receivedAt,
    url: m.url,
    ...extras,
  };
}

export const SCAN_DAYS = 365;

export const scanQuery = (now: number) =>
  `after:${Math.floor((now - SCAN_DAYS * DAY_MS) / 1000)} (from:payments.interac.ca OR from:paypal OR subject:(card OR purchase OR transaction OR charged OR activity OR withdrawal))`;

export async function scanTransactions(
  accounts: StoredAccount[],
  search: (account: StoredAccount) => Promise<FetchedMessage[]>,
): Promise<Pick<MailDigest, "items" | "transfers" | "errors">> {
  const items: MailItem[] = [];
  const transfers: MailTransfer[] = [];
  const errors: MailDigest["errors"] = [];
  await Promise.all(
    accounts.map(async (account) => {
      try {
        for (const m of await search(account)) {
          const transfer = parseTransfer(account.id, m);
          if (transfer) {
            transfers.push(transfer);
            continue;
          }
          const item = toMailItem(account, m);
          if (item?.category !== "order") continue;
          const details = extractOrderDetails(item.subject, m.text ?? m.snippet);
          items.push(details.length ? { ...item, details } : item);
        }
      } catch (err) {
        errors.push(accountError(account, err));
      }
    }),
  );
  return { items, transfers, errors };
}
