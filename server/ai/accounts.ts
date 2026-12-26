import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { AiError } from "./errors";

export const PLANS = ["claude", "codex", "gemini"] as const;
export type Plan = (typeof PLANS)[number];
export const MAIN = "main";
const FOLDER_VAR: Partial<Record<Plan, string>> = { claude: "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME" };
const ID = /^[a-f0-9]{8}$/;
const MAX_PER_PLAN = 8;
const REST = 15 * 60 * 1000;

export interface Account {
  id: string;
  plan: Plan;
  name: string;
}

interface Saved {
  next: boolean;
  accounts: Account[];
}

const main = (plan: Plan): Account => ({ id: MAIN, plan, name: "Main" });

function clean(raw: unknown): Saved {
  const r = (raw ?? {}) as { next?: unknown; accounts?: unknown };
  const seen = new Set<string>();
  const accounts = (Array.isArray(r.accounts) ? r.accounts : []).flatMap((a: Partial<Account> | null): Account[] => {
    const known = PLANS.includes(a?.plan as Plan) && typeof a?.id === "string" && (a.id === MAIN || (ID.test(a.id) && FOLDER_VAR[a.plan!]));
    const key = `${a?.plan} ${a?.id}`;
    if (!known || seen.has(key)) return [];
    seen.add(key);
    return [{ id: a!.id!, plan: a!.plan!, name: String(a!.name ?? "").trim().slice(0, 40) || "Account" }];
  });
  return { next: r.next !== false, accounts: [...accounts, ...PLANS.filter((p) => !seen.has(`${p} ${MAIN}`)).map(main)] };
}

export function createAccounts(root = path.join(homedir(), ".luma", "accounts")) {
  const file = path.join(root, "accounts.json");
  const limited = new Map<string, number>();
  let state: Saved;
  try {
    state = clean(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    state = clean(null);
  }

  function save(next: Saved) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    writeFileSync(`${file}.new`, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(`${file}.new`, file);
    state = next;
  }

  const of = (plan: Plan) => state.accounts.filter((a) => a.plan === plan);
  const find = (plan: unknown, id: unknown) => {
    const account = state.accounts.find((a) => a.plan === plan && a.id === id);
    if (!account) throw new AiError("That account is gone. Reload Settings.", 404);
    return account;
  };
  const folder = (a: Account) => (a.id === MAIN ? null : path.join(root, a.id));
  const key = (a: Account) => `${a.plan} ${a.id}`;
  const isLimited = (a: Account) => (limited.get(key(a)) ?? 0) > Date.now();

  return {
    of,
    isLimited,
    next: () => state.next,
    env: (a: Account): Record<string, string> => {
      const dir = folder(a);
      return dir ? { [FOLDER_VAR[a.plan]!]: dir } : {};
    },
    order(plan: Plan): Account[] {
      const all = of(plan);
      if (!state.next) return all.slice(0, 1);
      return [...all.filter((a) => !isLimited(a)), ...all.filter(isLimited)];
    },
    markLimited: (a: Account) => void limited.set(key(a), Date.now() + REST),
    setNext: (next: boolean) => save({ ...state, next }),
    add(plan: unknown, name: unknown): Account {
      if (!PLANS.includes(plan as Plan) || !FOLDER_VAR[plan as Plan]) throw new AiError("Only Claude and Codex can hold more than one account");
      if (typeof name !== "string" || !name.trim()) throw new AiError("Give the account a name");
      if (of(plan as Plan).length >= MAX_PER_PLAN) throw new AiError(`Up to ${MAX_PER_PLAN} accounts of one kind`);
      const account: Account = { id: randomBytes(4).toString("hex"), plan: plan as Plan, name: name.trim().slice(0, 40) };
      mkdirSync(path.join(root, account.id), { recursive: true, mode: 0o700 });
      save({ ...state, accounts: [...state.accounts, account] });
      return account;
    },
    first(plan: unknown, id: unknown) {
      const account = find(plan, id);
      save({ ...state, accounts: [account, ...state.accounts.filter((a) => a !== account)] });
    },
    async remove(plan: unknown, id: unknown) {
      const account = find(plan, id);
      const dir = folder(account);
      if (!dir) throw new AiError("The main account belongs to the program itself. Sign out there.");
      save({ ...state, accounts: state.accounts.filter((a) => a !== account) });
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

export type Accounts = ReturnType<typeof createAccounts>;
