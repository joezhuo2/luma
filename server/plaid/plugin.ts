import type { Connect, Plugin } from "vite";
import type { RequireUser } from "../auth/requireUser";
import { CalendarError } from "../calendar/errors";
import { readJsonBody, sendJson } from "../calendar/plugin";
import { PlaidError } from "./errors";
import { windowsCipher, type Cipher } from "./cipher";
import { createPlaidStore, type StoredItem } from "./store";

const ROUTE_PREFIX = "/api/plaid";
const HISTORY_DAYS = 365;
const PAGE = 500;
const MAX_RESTARTS = 3;
const TIMEOUT_MS = 60_000;
const LOGIN_CODES = new Set(["ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "PENDING_DISCONNECT", "ACCESS_NOT_GRANTED"]);
const GONE_CODES = new Set(["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"]);

export interface PlaidConfig {
  clientId?: string;
  secret?: string;
  env?: string;
  rootDir?: string;
  cipher?: Cipher;
}

interface PlaidAccount {
  account_id: string;
  name: string;
  mask: string | null;
  type: string;
  balances: { current: number | null; iso_currency_code: string | null };
}

interface PlaidTransaction {
  transaction_id: string;
  account_id: string;
  amount: number;
  date: string;
  authorized_date: string | null;
  name: string;
  merchant_name?: string | null;
  iso_currency_code: string | null;
  pending: boolean;
  personal_finance_category?: { detailed?: string } | null;
}

interface SyncPage {
  accounts: PlaidAccount[];
  added: PlaidTransaction[];
  modified: PlaidTransaction[];
  removed: { transaction_id: string }[];
  next_cursor: string;
  has_more: boolean;
  transactions_update_status?: string;
}

interface LinkSession {
  finished_at?: string | null;
  on_success?: unknown;
  results?: { item_add_results?: { public_token: string; institution?: { name?: string } | null }[] } | null;
}

const toAccount = (a: PlaidAccount) => ({
  id: a.account_id,
  name: a.name,
  mask: a.mask,
  type: a.type,
  current: a.balances.current,
  currency: a.balances.iso_currency_code,
});

const toTransaction = (t: PlaidTransaction) => ({
  id: t.transaction_id,
  accountId: t.account_id,
  amount: t.amount,
  date: t.authorized_date || t.date,
  name: (t.merchant_name || t.name || "Bank transaction").replace(/\s+/g, " ").trim().slice(0, 120),
  currency: t.iso_currency_code,
  category: t.personal_finance_category?.detailed ?? "",
});

export function createPlaidMiddleware(config: PlaidConfig, requireUser?: RequireUser): Connect.NextHandleFunction {
  const cipher = config.cipher ?? windowsCipher;
  const store = createPlaidStore(config.rootDir ?? process.cwd(), cipher);
  const origin = `https://${config.env === "sandbox" ? "sandbox" : "production"}.plaid.com`;
  const exchanged = new Set<string>();

  async function call<T>(route: string, body: Record<string, unknown>): Promise<T> {
    if (!config.clientId || !config.secret) throw new PlaidError("PLAID_CLIENT_ID and PLAID_SECRET are not set", 503);
    let res: Response;
    try {
      res = await fetch(`${origin}${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "PLAID-CLIENT-ID": config.clientId, "PLAID-SECRET": config.secret, "Plaid-Version": "2020-09-14" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new PlaidError("Plaid could not be reached", 502);
    }
    const data = (await res.json().catch(() => null)) as (T & { error_code?: string; error_message?: string; display_message?: string | null }) | null;
    if (res.ok && data) return data;
    throw new PlaidError(data?.display_message || data?.error_message || `Plaid replied ${res.status}`, 502, data?.error_code);
  }

  async function link(itemId?: string) {
    if (!itemId) await cipher.encrypt("check");
    const { link_token, hosted_link_url } = await call<{ link_token: string; hosted_link_url: string }>("/link/token/create", {
      client_name: "Luna",
      language: "en",
      country_codes: ["CA", "US"],
      user: { client_user_id: "luna" },
      hosted_link: {},
      ...(itemId
        ? { access_token: await store.tokenOf(await store.get(itemId)) }
        : { products: ["transactions"], transactions: { days_requested: HISTORY_DAYS } }),
    });
    return { url: hosted_link_url, linkToken: link_token };
  }

  async function finishLink(linkToken: string, itemId?: string): Promise<"waiting" | "connected" | "closed"> {
    const { link_sessions: sessions = [] } = await call<{ link_sessions?: LinkSession[] }>("/link/token/get", { link_token: linkToken });
    const results = sessions.flatMap((s) => s.results?.item_add_results ?? []);
    if (itemId && sessions.some((s) => s.finished_at && (s.on_success || s.results?.item_add_results?.length))) {
      await store.patch(itemId, { needsLogin: false });
      return "connected";
    }
    if (!itemId && results.length) {
      for (const r of results) {
        if (exchanged.has(r.public_token)) continue;
        const { access_token, item_id } = await call<{ access_token: string; item_id: string }>("/item/public_token/exchange", { public_token: r.public_token });
        exchanged.add(r.public_token);
        await store.add(item_id, r.institution?.name || "Bank", access_token);
      }
      return "connected";
    }
    return sessions.length > 0 && sessions.every((s) => s.finished_at) ? "closed" : "waiting";
  }

  async function pull(item: StoredItem) {
    const access_token = await store.tokenOf(item);
    for (let attempt = 1; ; attempt++) {
      const added: PlaidTransaction[] = [];
      const modified: PlaidTransaction[] = [];
      const removed: string[] = [];
      let cursor = item.cursor;
      try {
        for (;;) {
          const page = await call<SyncPage>("/transactions/sync", { access_token, count: PAGE, ...(cursor ? { cursor } : {}) });
          added.push(...page.added);
          modified.push(...page.modified);
          removed.push(...page.removed.map((r) => r.transaction_id));
          cursor = page.next_cursor;
          if (page.has_more) continue;
          return {
            accounts: page.accounts.map(toAccount),
            transactions: [...added, ...modified].filter((t) => !t.pending).map(toTransaction),
            removed,
            cursor,
            ready: page.transactions_update_status === "HISTORICAL_UPDATE_COMPLETE",
          };
        }
      } catch (err) {
        if (!(err instanceof PlaidError) || err.code !== "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" || attempt >= MAX_RESTARTS) throw err;
      }
    }
  }

  async function sync() {
    const banks = [];
    for (const item of await store.list()) {
      const base = { id: item.id, institution: item.institution };
      try {
        banks.push({ ...base, ...(await pull(item)) });
        if (item.needsLogin) await store.patch(item.id, { needsLogin: false });
      } catch (err) {
        if (!(err instanceof PlaidError)) throw err;
        if (LOGIN_CODES.has(err.code)) await store.patch(item.id, { needsLogin: true });
        banks.push({ ...base, error: err.message });
      }
    }
    return { banks };
  }

  async function disconnect(id: string) {
    const item = await store.get(id);
    let revoked = true;
    try {
      await call("/item/remove", { access_token: await store.tokenOf(item) });
    } catch (err) {
      const unreadable = err instanceof PlaidError && err.status === 500;
      if (!unreadable && !(err instanceof PlaidError && GONE_CODES.has(err.code))) throw err;
      revoked = !unreadable;
    }
    await store.remove(id);
    return { ok: true, revoked };
  }

  return (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return next();

    return (async () => {
      try {
        if (!requireUser) throw new PlaidError("Auth is not configured on the server", 503);
        if (!(await requireUser(req))) throw new PlaidError("Unauthorized", 401);
        const route = `${(req.method ?? "GET").toUpperCase()} ${url.pathname.slice(ROUTE_PREFIX.length)}`;
        const body = req.method === "POST" ? ((await readJsonBody(req)) as Record<string, unknown>) : {};
        const text = (key: string) => {
          const value = body[key];
          if (typeof value !== "string" || !value) throw new PlaidError(`${key} is required`);
          return value;
        };
        const itemId = body.itemId === undefined ? undefined : text("itemId");

        switch (route) {
          case "GET /status": {
            const configured = Boolean(config.clientId && config.secret);
            const banks = (await store.list()).map(({ id, institution, needsLogin }) => ({ id, institution, needsLogin: !!needsLogin }));
            return sendJson(res, 200, { configured, banks });
          }
          case "POST /link":
            return sendJson(res, 200, await link(itemId));
          case "POST /link/finish":
            return sendJson(res, 200, { state: await finishLink(text("linkToken"), itemId) });
          case "POST /sync":
            return sendJson(res, 200, await sync());
          case "POST /commit":
            await store.patch(text("itemId"), { cursor: text("cursor") });
            return sendJson(res, 200, { ok: true });
          case "POST /disconnect":
            return sendJson(res, 200, await disconnect(text("itemId")));
          default:
            throw new PlaidError(`Unknown route: ${url.pathname}`, 404);
        }
      } catch (err) {
        if (err instanceof CalendarError) return sendJson(res, err.status, { error: err.message });
        console.error("[plaid] request failed:", err instanceof Error ? err.name : "unknown");
        sendJson(res, 500, { error: "The bank request failed" });
      }
    })();
  };
}

export function plaidApi(config: PlaidConfig, requireUser?: RequireUser): Plugin {
  const middleware = createPlaidMiddleware(config, requireUser);
  return {
    name: "luna:plaid-api",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
