import { calendarEventsQuery, calendarWasConnected, type CalendarEvent } from "@/hooks/useGoogleCalendar";
import { pickedCalendarId } from "@/hooks/useTodayCapacity";
import { fetchRawNote, fetchVaultNotes } from "@/hooks/useVault";
import { fetchGithubActivity, fetchPcTimes, sleepBefore } from "@/lib/orbit/activity";
import { excerpt, matches, span, type LifeFact, type LifeQuery, type LifeSource } from "@/lib/ai/askLife";
import { splitNote } from "@/lib/obsidian/frontmatter";
import { installedModules } from "@/lib/settings/installedModules";
import { tradeLine } from "@/lib/trades/ledgerAi";
import { fetchMailMessages, mailWasConnected } from "@/lib/mail/mail";
import { db } from "@/lib/data/localDb";
import { isDesktop, usesSidecar } from "@/lib/native/platform";
import { buildLedger, usdPerCad } from "@/lib/trades/tradeLedger";
import { statRows } from "@/lib/trades/tradeStats";
import { fetchTrades } from "@/lib/trades/trades";
import { addDays, toLocalDateStr } from "@/lib/utils";
import type { Task } from "@/contexts/AppContext";
import type { VaultNote } from "@/lib/obsidian/vaultCore";
import type { TabId } from "@/modules/registry";
import { errorText } from "@/lib/values";

const NOTES = 12;
const DAYS_BACK = 120;
const DAY_CHARS = 700;

const contentOf = (n: VaultNote) => (n as { content?: string }).content;

/** `2026-12-14.md` and `daily-12-14-2026.md` both name a day. */
export function dayOfNote(path: string): string | null {
  const name = path.split("/").pop()!.replace(/\.md$/i, "");
  const plain = /^(\d{4}-\d{2}-\d{2})$/.exec(name);
  if (plain) return plain[1];
  const m = /^daily-(\d{1,2})-(\d{1,2})-(\d{4})$/i.exec(name);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

export function plainDay(raw: string): string {
  let body = raw;
  try {
    body = splitNote(raw).body;
  } catch {
    // Broken frontmatter: show the note as it is.
  }
  return body.replace(/<!--[\s\S]*?-->/g, "").replace(/\*\*/g, "").replace(/^#+ .*\d{4}.*$/gm, "").replace(/\n{2,}/g, "\n").trim();
}

const bodyOf = async (n: VaultNote) => contentOf(n) ?? (await fetchRawNote(n.path)).content;

async function notesFacts(notes: VaultNote[], { words }: LifeQuery): Promise<LifeFact[]> {
  const ranked = notes
    .filter((n) => !dayOfNote(n.path))
    .map((n) => {
      const inBody = matches(contentOf(n) ?? n.excerpt ?? "", words);
      return { n, score: matches(`${n.path} ${n.title}`, words) * 3 + matches(n.tags.join(" "), words) * 2 + inBody };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.n.mtime - a.n.mtime)
    .slice(0, NOTES);
  return Promise.all(ranked.map(async ({ n }) => ({ source: "notes" as const, title: n.title, detail: n.path, text: excerpt(await bodyOf(n), words), open: { kind: "note" as const, id: n.path } })));
}

async function dayFacts(notes: VaultNote[], query: LifeQuery, today: string): Promise<LifeFact[]> {
  const { from, to } = span(query, today, DAYS_BACK);
  const byDay = new Map<string, VaultNote[]>();
  for (const n of notes) {
    const day = dayOfNote(n.path);
    if (day && day >= from && day <= to) byDay.set(day, [...(byDay.get(day) ?? []), n]);
  }
  const times = await fetchPcTimes().catch(() => ({ apps: {}, active: {} }));
  const days = [...new Set([...byDay.keys(), ...Object.keys(times.active).filter((d) => d >= from && d <= to)])].sort().reverse();
  const facts = await Promise.all(
    days.map(async (day): Promise<LifeFact | null> => {
      const own = byDay.get(day) ?? [];
      const texts = await Promise.all(own.map(async (n) => plainDay(await bodyOf(n))));
      const slept = texts.some((t) => /^Slept:/m.test(t)) ? null : sleepBefore(times, day);
      const text = [...texts, slept ? `Slept about ${slept.hours.toFixed(1)} h (estimated from PC use)` : ""].filter(Boolean).join("\n").slice(0, DAY_CHARS);
      return text ? { source: "days", title: day, detail: new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }), text, open: own[0] ? { kind: "note", id: own[0].path } : null } : null;
    }),
  );
  return facts.filter((f): f is LifeFact => !!f);
}

async function tradeFacts(query: LifeQuery, today: string): Promise<LifeFact[]> {
  const { events, fx, journal } = await fetchTrades();
  const { from, to } = span(query, today, DAYS_BACK);
  const day = (iso: string) => toLocalDateStr(new Date(iso));
  const rows = statRows(buildLedger(events, today).positions, journal, usdPerCad(fx)).filter((r) => day(r.closedAt) >= from && day(r.closedAt) <= to);
  const byDay = new Map<string, typeof rows>();
  for (const r of rows) byDay.set(day(r.closedAt), [...(byDay.get(day(r.closedAt)) ?? []), r]);
  return [...byDay]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([d, list]) => ({
      source: "trades",
      title: `Trades closed ${d}`,
      detail: `${list.length} closed, total ${list.reduce((s, r) => s + r.pnl, 0).toFixed(2)} USD`,
      text: list.map(tradeLine).join("\n").slice(0, 2500),
      open: { kind: "page", id: "trades" },
    }));
}

async function mailFacts({ from, to, words }: LifeQuery): Promise<LifeFact[]> {
  const { items } = await fetchMailMessages();
  return items
    .map((m) => ({ m, day: toLocalDateStr(new Date(m.receivedAt)), score: matches(`${m.from} ${m.fromAddress} ${m.subject} ${m.snippet}`, words) }))
    .filter((x) => (!from || x.day >= from) && (!to || x.day <= to) && (x.score > 0 || !words.length))
    .sort((a, b) => b.score - a.score || b.day.localeCompare(a.day))
    .slice(0, 25)
    .map(({ m, day }) => ({ source: "mail", title: m.subject, detail: `from ${m.from}, ${day}`, text: m.snippet.slice(0, 400), open: { kind: "url", id: m.url } }));
}

async function calendarFacts(query: LifeQuery, today: string, fetchEvents: (range: Parameters<typeof calendarEventsQuery>[0]) => Promise<CalendarEvent[]>): Promise<LifeFact[]> {
  const { from, to } = span({ ...query, to: query.to ?? addDays(today, 30) }, today, 150);
  const events = await fetchEvents({ calendarId: pickedCalendarId(), timeMin: new Date(`${from}T00:00:00`).toISOString(), timeMax: new Date(`${addDays(to, 1)}T00:00:00`).toISOString() });
  return events
    .map((e) => ({ e, score: matches(`${e.summary} ${e.location ?? ""} ${e.description ?? ""}`, query.words) }))
    .filter((x) => x.score > 0 || (!!query.from && events.length <= 120))
    .sort((a, b) => b.score - a.score || b.e.startISO.localeCompare(a.e.startISO))
    .slice(0, 60)
    .map(({ e }) => ({ source: "calendar", title: e.summary, detail: e.allDay ? e.startDate : new Date(e.startISO).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }), text: [e.location, e.description?.replace(/<[^>]+>/g, " ").slice(0, 200)].filter(Boolean).join("\n"), open: { kind: "page", id: "calendar" } }));
}

async function codeFacts(query: LifeQuery, today: string): Promise<LifeFact[]> {
  const { from, to } = span(query, today, 30);
  const a = await fetchGithubActivity(from, to);
  const list = (title: string, items: { repo: string; title: string; at: string; url: string }[]): LifeFact[] =>
    items.length ? [{ source: "code", title, detail: `${from} to ${to}`, text: items.map((i) => `${toLocalDateStr(new Date(i.at))} ${i.repo}: ${i.title}`).join("\n").slice(0, 2500), open: null }] : [];
  return [
    ...a.commits.map((c): LifeFact => ({ source: "code", title: `${c.count} commits in ${c.repo}`, detail: `${from} to ${to}`, text: c.titles.join("\n").slice(0, 900), open: null })),
    ...list("Releases", a.releases),
    ...list("Merged pull requests", a.merged),
    ...list("Closed issues", a.closed),
  ];
}

async function taskFacts(tasks: Task[], query: LifeQuery, today: string): Promise<LifeFact[]> {
  const { from, to } = span(query, today, 60);
  const min = new Date(`${from}T00:00:00`).toISOString();
  const max = new Date(`${addDays(to, 1)}T00:00:00`).toISOString();
  const { data } = await db.from("task_completions").select("title, completed_at").gte("completed_at", min).lt("completed_at", max).order("completed_at").limit(500);
  const done = ((data ?? []) as { title: string; completed_at: string }[]).map((t) => `${toLocalDateStr(new Date(t.completed_at))} ${t.title}`);
  const open = tasks.filter((t) => !t.completed).map((t) => `${t.name}, due ${t.endDate}`);
  const fact = (title: string, lines: string[]): LifeFact[] => (lines.length ? [{ source: "tasks", title, detail: "", text: lines.join("\n").slice(0, 2500), open: { kind: "page", id: "tasks" } }] : []);
  return [...fact(`Finished tasks, ${from} to ${to}`, done.reverse()), ...fact("Open tasks", open)];
}

const NAMES: Record<LifeSource, string> = { notes: "notes", days: "daily notes", trades: "trades", mail: "mail", calendar: "the calendar", code: "GitHub", tasks: "tasks" };

/** Reads every source the question needs. One that fails is named instead of stopping the answer. */
export async function gatherLife(
  query: LifeQuery,
  today: string,
  tasks: Task[],
  fetchEvents: Parameters<typeof calendarFacts>[2],
): Promise<{ facts: LifeFact[]; missing: string[] }> {
  const has = (id: TabId) => installedModules.isInstalled(id);
  let vault: Promise<VaultNote[]> | null = null;
  const notes = () => (vault ??= fetchVaultNotes());
  const read: Record<LifeSource, (() => Promise<LifeFact[]>) | null> = {
    notes: async () => notesFacts(await notes(), query),
    days: async () => dayFacts(await notes(), query, today),
    trades: has("trades") && (!usesSidecar() || mailWasConnected()) ? () => tradeFacts(query, today) : null,
    mail: has("mail") && (!usesSidecar() || mailWasConnected()) ? () => mailFacts(query) : null,
    calendar: has("calendar") && (!usesSidecar() || calendarWasConnected()) ? () => calendarFacts(query, today, fetchEvents) : null,
    code: isDesktop() ? () => codeFacts(query, today) : null,
    tasks: has("tasks") ? () => taskFacts(tasks, query, today) : null,
  };
  const missing: string[] = [];
  const parts = await Promise.all(
    query.sources.map(async (source) => {
      const reader = read[source];
      if (!reader) return missing.push(`${NAMES[source]} is not connected`), [];
      try {
        return await reader();
      } catch (err) {
        missing.push(`${NAMES[source]} could not be read (${errorText(err)})`);
        return [];
      }
    }),
  );
  return { facts: parts.flat(), missing };
}
