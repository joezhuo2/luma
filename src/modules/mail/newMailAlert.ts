import type { MailItem } from "@/lib/mail/mail";
import type { PlannedAlert } from "@/lib/app/notifications";

const LONG = 160;
const SHORT = 70;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const subjectOf = (item: MailItem) => item.subject.trim() || "(No subject)";

function charOf(code: string): string {
  const named = NAMED[code.toLowerCase()];
  if (named) return named;
  const at = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return at <= 0x10ffff ? String.fromCodePoint(at) : "";
}

function snippetOf(item: MailItem, max: number): string {
  const text = (item.snippet ?? "")
    .replace(/&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (_, code: string) => charOf(code))
    .replace(/[\p{Cf}\u034f]+/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const letters = [...text];
  return letters.length > max ? `${letters.slice(0, max).join("").trimEnd()}…` : text;
}

const lineOf = (item: MailItem) => [`${item.from}: ${subjectOf(item)}`, snippetOf(item, SHORT)].filter(Boolean).join(" · ");

export function newMailAlert(baseline: ReadonlySet<string> | null, items: MailItem[]): PlannedAlert | null {
  if (!baseline) return null;
  const fresh = items.filter((i) => !baseline.has(i.id)).sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
  if (fresh.length === 0) return null;
  const key = `mail:${fresh.map((i) => i.id).sort().join(",")}`;
  if (fresh.length === 1) return { key, title: `New mail from ${fresh[0].from}`, body: [subjectOf(fresh[0]), snippetOf(fresh[0], LONG)].filter(Boolean).join("\n") };
  return { key, title: `${fresh.length} new emails`, body: fresh.slice(0, 2).map(lineOf).join("\n") };
}
