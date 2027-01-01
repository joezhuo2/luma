import { instrumentLabel, type TradeJournal } from "./trades";
import type { Position } from "./tradeLedger";
import { toLocalDateStr } from "../utils";

type Op = ">" | ">=" | "<" | "<=" | "=";
type Test = (p: Position, j?: TradeJournal) => boolean;

const GRADES = "FDCBA";

const compare = (a: number | string, op: Op, b: number | string) =>
  op === ">" ? a > b : op === ">=" ? a >= b : op === "<" ? a < b : op === "<=" ? a <= b : a === b;

const localDay = (iso: string) => toLocalDateStr(new Date(iso));
const tradeDay = (p: Position) => localDay(p.status === "open" ? p.openedAt : (p.closedAt ?? p.openedAt));
const settled = (p: Position) => p.status !== "open" && !p.incomplete;

const DATE = String.raw`(\d{1,2}/\d{1,2}/\d{4}|\d{4}-\d{1,2}-\d{1,2})`;
const RANGE = new RegExp(`^${DATE}(?:(?:-|\\.\\.)${DATE})?$`);

function parseDay(text: string): string | null {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const [y, mo, d] = us ? [us[3], us[1], us[2]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!y || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return null;
  return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

const num = (text: string) => (/^[-+]?\$?\d+(\.\d+)?$/.test(text) ? Number(text.replace("$", "")) : null);

function filterTest(key: string, op: Op | undefined, value: string): Test | null {
  const v = value.toLowerCase();
  switch (key) {
    case "grade": {
      if (v === "none") return !op || op === "=" ? (_p, j) => !j?.grade : null;
      const rank = GRADES.indexOf(value.toUpperCase());
      if (value.length !== 1 || rank < 0) return null;
      return (_p, j) => !!j?.grade && compare(GRADES.indexOf(j.grade), op ?? "=", rank);
    }
    case "rules": {
      if (op && op !== "=") return null;
      if (["yes", "y", "true"].includes(v)) return (_p, j) => j?.followedRules === true;
      if (["no", "n", "false"].includes(v)) return (_p, j) => j?.followedRules === false;
      return null;
    }
    case "date": {
      const m = RANGE.exec(value);
      const from = m && parseDay(m[1]);
      if (!from) return null;
      const to = m[2] ? parseDay(m[2]) : from;
      if (!to || (op && m[2])) return null;
      return op ? (p) => compare(tradeDay(p), op, from) : (p) => tradeDay(p) >= from && tradeDay(p) <= to;
    }
    case "pl": {
      const pct = value.endsWith("%");
      const n = num(pct ? value.slice(0, -1) : value);
      if (n === null) return null;
      return (p) => settled(p) && compare(pct ? p.pnlPct : p.realizedPnl, op ?? "=", n);
    }
    case "held": {
      const n = num(value.replace(/d$/i, ""));
      return n === null ? null : (p) => compare(p.holdDays, op ?? "=", n);
    }
    case "tag":
      return op && op !== "=" ? null : (_p, j) => !!j?.tags.some((t) => t.toLowerCase().includes(v));
    case "taken":
      if (op && op !== "=") return null;
      if (["yes", "y", "true"].includes(v)) return (p) => !p.notTaken;
      if (["no", "n", "false"].includes(v)) return (p) => !!p.notTaken;
      return null;
    case "missed":
      if (op && op !== "=") return null;
      if (["yes", "any", "all"].includes(v)) return (p) => !!p.notTaken;
      if (v === "skipped" || v === "signal") return (p) => p.notTaken === "skipped";
      if (v === "gut") return (p) => p.notTaken === "gut";
      return null;
    case "setup":
      return op && op !== "=" ? null : (_p, j) => !!j?.setup?.toLowerCase().includes(v);
    case "account":
      return op && op !== "=" ? null : (p) => p.account.toLowerCase().includes(v);
    case "ticker":
    case "symbol":
      return op && op !== "=" ? null : (p) => p.symbol.toLowerCase() === v;
    case "type":
      if (op && op !== "=") return null;
      if (v === "stock" || v === "stocks") return (p) => p.kind === "stock";
      if (v === "option" || v === "options") return (p) => p.kind === "option";
      if (v === "call" || v === "calls") return (p) => p.option?.right === "call";
      if (v === "put" || v === "puts") return (p) => p.option?.right === "put";
      return null;
    case "side":
      return op && op !== "=" ? null : v === "long" || v === "short" ? (p) => p.direction === v : null;
    case "status":
      if (op && op !== "=") return null;
      if (v === "win") return (p) => settled(p) && p.realizedPnl > 0;
      if (v === "loss") return (p) => settled(p) && p.realizedPnl < 0;
      if (v === "incomplete") return (p) => p.incomplete;
      if (["open", "closed", "expired"].includes(v)) return (p) => p.status === v;
      return null;
    default:
      return null;
  }
}

const shown = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const usDay = (iso: string) => {
  const [y, m, d] = localDay(iso).split("-");
  return `${m}/${d}/${y}`;
};

function haystack(p: Position, j?: TradeJournal): string {
  const dates = [p.openedAt, p.closedAt].flatMap((iso) => (iso ? [shown(iso), usDay(iso), localDay(iso)] : []));
  const marker = p.notTaken ? ["not taken", "missed", p.notTaken === "gut" ? "gut call" : "skipped signal"] : [];
  return [instrumentLabel(p), p.symbol, p.instrument, p.account, p.status, j?.thesis, j?.review, j?.grade, j?.setup, ...(j?.tags ?? []), ...marker, ...dates].join(" \n ").toLowerCase();
}

const TOKEN = /^([a-z]+)(:(?:>=|<=|>|<|=)?|>=|<=|>|<|=)(.+)$/i;

export function tradeMatcher(query: string): Test {
  const tests = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word): Test => {
      const m = TOKEN.exec(word);
      const sep = m?.[2].replace(/^:/, "");
      const test = m && filterTest(m[1].toLowerCase(), (sep || undefined) as Op | undefined, m[3]);
      if (test) return test;
      const w = word.toLowerCase();
      return (p, j) => haystack(p, j).includes(w);
    });
  return (p, j) => tests.every((t) => t(p, j));
}
