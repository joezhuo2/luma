import { extractOrderDetails } from "./details";
import { accountError, parseTransfer, toMailItem, transferId } from "./transfers";
import type { MailAi } from "./ai";
import type { MailCache } from "./cache";
import type { MailStore } from "./store";
import type { SubscriptionStore } from "./subscriptionStore";
import type { FetchedMessage, MailDigest, MailItem, MailTransfer, StoredAccount } from "./types";

const CACHE_MS = 5 * 60 * 1000;
const DAY_MS = 86_400_000;

export interface FetchRange {
  since: number;
  newest: number;
  known: ReadonlySet<string>;
}

export interface DigestDeps {
  store: MailStore;
  ai: MailAi;
  cache: MailCache;
  subscriptions: SubscriptionStore;
  fetchAccount: (account: StoredAccount, range: FetchRange) => Promise<FetchedMessage[]>;
}

type BuiltDigest = Omit<MailDigest, "subscriptions">;

export function createDigest({ store, ai, cache, subscriptions, fetchAccount }: DigestDeps) {
  let last: { at: number; digest: BuiltDigest } | undefined;

  async function build(): Promise<BuiltDigest> {
    const accounts = await store.list();
    const { fetchDays, retainDays } = await cache.settings();
    const now = Date.now();
    const errors: MailDigest["errors"] = [];

    await Promise.all(
      accounts.map(async (account) => {
        try {
          const cached = await cache.messages(account.id);
          const range = {
            since: now - fetchDays * DAY_MS,
            newest: Math.max(0, ...cached.map((m) => Date.parse(m.receivedAt))),
            known: new Set(cached.map((m) => m.messageId)),
          };
          await cache.merge(account.id, await fetchAccount(account, range));
        } catch (err) {
          errors.push(accountError(account, err));
        }
      }),
    );
    await cache.prune(
      accounts.map((a) => a.id),
      now - retainDays * DAY_MS,
    );

    const items: MailItem[] = [];
    const transfers: MailTransfer[] = [];
    const bodies = new Map<string, string>();
    const cachedIds = new Set<string>();
    for (const account of accounts) {
      for (const m of await cache.messages(account.id)) {
        cachedIds.add(transferId(account.id, m.messageId));
        const transfer = parseTransfer(account.id, m);
        if (transfer) transfers.push(transfer);
        const item = toMailItem(account, m);
        if (!item) continue;
        bodies.set(item.id, m.text ?? m.snippet);
        items.push(item);
      }
    }

    const unsure = items.filter((item) => !item.confident);
    const verdicts = await ai.classify(unsure);
    const kept = items.flatMap((item): MailItem[] => {
      const verdict = verdicts.get(item.id);
      if (!verdict) return [item];
      if (!verdict.category) return [];
      const { amount, dueDate, company, jobStatus, deliveryDate, orderStatus, subscription: ruled, ...rest } = item;
      const rules = verdict.category === item.category ? { amount, dueDate, company, jobStatus, deliveryDate, orderStatus } : {};
      const subscription = verdict.subscription === undefined && verdict.category !== "job" && verdict.category !== "security" ? ruled : verdict.subscription || undefined;
      return [{ ...rest, ...rules, ...verdict, subscription, category: verdict.category, confident: true, classifiedBy: "ai" }];
    }).filter((item) => item.category !== "subscription" || item.subscription);

    for (const item of kept) {
      if (item.category !== "order") continue;
      const details = extractOrderDetails(item.subject, bodies.get(item.id) ?? "");
      if (details.length) item.details = details;
    }

    await subscriptions.sync(await store.list(), kept, cachedIds);
    kept.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    return { generatedAt: new Date().toISOString(), items: kept, transfers, errors };
  }

  async function get(refresh = false): Promise<MailDigest> {
    let digest = !refresh && last && Date.now() - last.at < CACHE_MS ? last.digest : undefined;
    if (!digest) {
      digest = await build();
      last = { at: Date.now(), digest };
    }
    return { ...digest, subscriptions: await subscriptions.list(await store.list()) };
  }

  return {
    get,
    clear: () => {
      last = undefined;
    },
  };
}
