import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { loadJson, setAside, writeAtomic } from "../files";
import type { FetchedMessage, MailCacheSettings } from "./types";

const FILE = "mail-cache.json";
export const DEFAULT_CACHE_SETTINGS: MailCacheSettings = { fetchDays: 30, retainDays: 90 };
const RELEASE_MS = 5_000;
const MAX_FETCH_DAYS = 90;
const MAX_RETAIN_DAYS = 365;

interface CacheState {
  settings: MailCacheSettings;
  accounts: Record<string, FetchedMessage[]>;
}

const clampDays = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

export function normalizeCacheSettings(raw: Partial<Record<keyof MailCacheSettings, unknown>>, base = DEFAULT_CACHE_SETTINGS): MailCacheSettings {
  const fetchDays = clampDays(raw.fetchDays, base.fetchDays, 1, MAX_FETCH_DAYS);
  return { fetchDays, retainDays: clampDays(raw.retainDays, Math.max(base.retainDays, fetchDays), fetchDays, MAX_RETAIN_DAYS) };
}

const isState = (value: unknown): value is Partial<CacheState> => !!value && typeof value === "object" && !Array.isArray(value);

export function createMailCache(rootDir: string, releaseMs = RELEASE_MS) {
  const file = path.join(rootDir, FILE);
  let loading: Promise<CacheState> | undefined;
  let settings: MailCacheSettings | undefined;
  let changes = 0;
  let saved = 0;
  let idle: NodeJS.Timeout | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  function releaseSoon() {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (saved === changes) loading = undefined;
    }, releaseMs).unref();
  }

  async function read(): Promise<CacheState> {
    const loaded = await loadJson(file, isState);
    if (loaded.state === "damaged") await setAside(file);
    const parsed = loaded.state === "ok" ? loaded.value : {};
    const accounts: CacheState["accounts"] = {};
    for (const [id, messages] of Object.entries(parsed.accounts ?? {})) {
      if (Array.isArray(messages)) accounts[id] = messages.filter((m) => typeof m?.messageId === "string" && typeof m.receivedAt === "string");
    }
    settings ??= normalizeCacheSettings(parsed.settings ?? {});
    return { settings, accounts };
  }

  async function load(): Promise<CacheState> {
    loading ??= read().catch((err) => {
      loading = undefined;
      throw err;
    });
    const state = await loading;
    releaseSoon();
    return state;
  }

  function save(): Promise<void> {
    const run = queue.then(async () => {
      if (saved === changes) return;
      const state = await load();
      const at = changes;
      await writeAtomic(file, JSON.stringify(state));
      saved = at;
      releaseSoon();
    });
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    settings: async () => settings ?? (await load()).settings,
    async setSettings(raw: Partial<Record<keyof MailCacheSettings, unknown>>): Promise<MailCacheSettings> {
      const s = await load();
      s.settings = settings = normalizeCacheSettings(raw, s.settings);
      changes++;
      await save();
      return s.settings;
    },
    messages: async (accountId: string) => (await load()).accounts[accountId] ?? [],
    async merge(accountId: string, fresh: FetchedMessage[]): Promise<void> {
      const s = await load();
      const byId = new Map((s.accounts[accountId] ?? []).map((m) => [m.messageId, m]));
      const news = fresh.filter((m) => !isDeepStrictEqual(byId.get(m.messageId), m));
      if (!news.length) return;
      for (const m of news) byId.set(m.messageId, m);
      s.accounts[accountId] = [...byId.values()];
      changes++;
    },
    async prune(accountIds: string[], olderThan: number): Promise<void> {
      const s = await load();
      const keep = new Set(accountIds);
      for (const [id, messages] of Object.entries(s.accounts)) {
        const kept = keep.has(id) ? messages.filter((m) => Date.parse(m.receivedAt) >= olderThan) : undefined;
        if (kept?.length === messages.length) continue;
        if (kept) s.accounts[id] = kept;
        else delete s.accounts[id];
        changes++;
      }
      await save();
    },
  };
}

export type MailCache = ReturnType<typeof createMailCache>;
