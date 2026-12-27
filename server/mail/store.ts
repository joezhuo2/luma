import { randomUUID } from "node:crypto";
import path from "node:path";
import { loadJson, serial, setAside, writeAtomic } from "../files";
import type { MailProvider, StoredAccount } from "./types";

const FILE = "mail-accounts.json";

function isAccount(value: unknown): value is StoredAccount {
  const a = value as Record<string, unknown> | null;
  return (
    !!a &&
    typeof a.id === "string" &&
    (a.provider === "google" || a.provider === "microsoft") &&
    typeof a.email === "string" &&
    typeof a.refreshToken === "string"
  );
}

const hasAccounts = (value: unknown): value is { accounts: unknown[] } => Array.isArray((value as { accounts?: unknown } | null)?.accounts);

export function createMailStore(rootDir: string) {
  const file = path.join(rootDir, FILE);

  async function load(): Promise<StoredAccount[]> {
    const loaded = await loadJson(file, hasAccounts);
    if (loaded.state === "damaged") await setAside(file);
    return loaded.state === "ok" ? loaded.value.accounts.filter(isAccount) : [];
  }

  const list = () => serial(file, load);

  function update<T>(fn: (accounts: StoredAccount[]) => { accounts: StoredAccount[]; result: T }): Promise<T> {
    return serial(file, async () => {
      const { accounts, result } = fn(await load());
      await writeAtomic(file, JSON.stringify({ accounts }, null, 2));
      return result;
    });
  }

  function upsert(provider: MailProvider, email: string, refreshToken: string): Promise<StoredAccount> {
    return update((accounts) => {
      const existing = accounts.find(
        (a) => a.provider === provider && a.email.toLowerCase() === email.toLowerCase(),
      );
      const account = { id: existing?.id ?? randomUUID(), provider, email, refreshToken };
      return {
        accounts: existing ? accounts.map((a) => (a === existing ? account : a)) : [...accounts, account],
        result: account,
      };
    });
  }

  function setToken(id: string, refreshToken: string): Promise<void> {
    return update((accounts) => ({
      accounts: accounts.map((a) => (a.id === id ? { ...a, refreshToken } : a)),
      result: undefined,
    }));
  }

  function remove(id: string): Promise<StoredAccount | null> {
    return update((accounts) => ({
      accounts: accounts.filter((a) => a.id !== id),
      result: accounts.find((a) => a.id === id) ?? null,
    }));
  }

  return { list, upsert, setToken, remove };
}

export type MailStore = ReturnType<typeof createMailStore>;
