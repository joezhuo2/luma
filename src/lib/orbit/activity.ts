import { isDesktop } from "@/lib/native/platform";
import { invoke } from "@/lib/native/setup";
import { addDays, toLocalDateStr } from "@/lib/utils";

export interface RepoCommits {
  repo: string;
  count: number;
  titles: string[];
}

export interface GithubLink {
  repo: string;
  title: string;
  url: string;
  at: string;
}

export interface GithubActivity {
  commits: RepoCommits[];
  releases: GithubLink[];
  merged: GithubLink[];
  closed: GithubLink[];
}

export const NO_ACTIVITY: GithubActivity = { commits: [], releases: [], merged: [], closed: [] };

type Raw = Record<string, unknown>;
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x): x is Raw => !!x && typeof x === "object") : []);
const at = (v: unknown, ...keys: string[]) => keys.reduce<unknown>((o, k) => (o as Raw | null | undefined)?.[k], v);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const short = (repo: unknown) => text(repo).split("/").pop()!;

/** `from` and `to` are the UTC instants asked for; releases come unfiltered from GitHub. */
export function parseActivity(raw: unknown, from: string, to: string): GithubActivity {
  const repos = list(at(raw, "data", "viewer", "repositories", "nodes"));
  const link = (n: Raw, when: string): GithubLink => ({ repo: short(at(n, "repository", "nameWithOwner")), title: `${text(n.title)} (#${Number(n.number)})`, url: text(n.url), at: text(n[when]) });
  const newest = (a: GithubLink, b: GithubLink) => b.at.localeCompare(a.at);
  return {
    commits: repos
      .map((r) => {
        const history = at(r, "defaultBranchRef", "target", "history");
        return { repo: short(r.nameWithOwner), count: Number(at(history, "totalCount") ?? 0), titles: list(at(history, "nodes")).map((n) => text(n.messageHeadline)) };
      })
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count),
    releases: repos
      .flatMap((r) => list(at(r, "releases", "nodes")).filter((n) => !n.isDraft).map((n) => ({ repo: short(r.nameWithOwner), title: text(n.tagName), url: text(n.url), at: text(n.publishedAt) })))
      .filter((r) => r.at >= from && r.at < to)
      .sort(newest),
    merged: list(at(raw, "data", "prs", "nodes")).map((n) => link(n, "mergedAt")).sort(newest),
    closed: list(at(raw, "data", "issues", "nodes")).map((n) => link(n, "closedAt")).sort(newest),
  };
}

const instant = (day: string) => new Date(`${day}T00:00:00`).toISOString().replace(".000Z", "Z");

/** Your commits on default branches, releases, merged pull requests and closed issues, both days included. Desktop only, through the GitHub CLI. */
export async function fetchGithubActivity(start: string, end: string): Promise<GithubActivity> {
  if (!isDesktop()) return NO_ACTIVITY;
  const from = instant(start);
  const to = instant(addDays(end, 1));
  return parseActivity(await invoke("github_activity", { from, to }), from, to);
}

export interface PcTimes {
  /** Seconds in front per app, by day. */
  apps: Record<string, Record<string, number>>;
  /** Spans of use as [start, end] in Unix seconds, by the day each began. */
  active: Record<string, [number, number][]>;
}

export async function fetchPcTimes(): Promise<PcTimes> {
  if (!isDesktop()) return { apps: {}, active: {} };
  return invoke<PcTimes>("taskbar_times");
}

/** "C:\\...\\nova.exe" and "Chrome" as a name a person reads. */
export const appName = (app: string) => (app.split("\\").pop() ?? app).split("!").pop()!.replace(/\.exe$/i, "");

export function topApps(times: PcTimes, day: string, limit = 5): { app: string; seconds: number }[] {
  const sums = new Map<string, number>();
  for (const [app, seconds] of Object.entries(times.apps[day] ?? {})) sums.set(appName(app), (sums.get(appName(app)) ?? 0) + seconds);
  return [...sums].map(([app, seconds]) => ({ app, seconds })).sort((a, b) => b.seconds - a.seconds).slice(0, limit);
}

const HOUR = 3600;

export interface Sleep {
  /** The day the sleep ended. */
  day: string;
  from: number;
  to: number;
  hours: number;
}

/**
 * The longest break of 3 to 16 hours without PC use that ends on `day` before 6 PM.
 * An estimate: a morning away from the PC reads as sleep.
 */
export function sleepBefore(times: PcTimes, day: string): Sleep | null {
  const spans = [addDays(day, -1), day].flatMap((d) => times.active[d] ?? []).sort((a, b) => a[0] - b[0]);
  const evening = new Date(`${addDays(day, -1)}T18:00:00`).getTime() / 1000;
  const latest = new Date(`${day}T18:00:00`).getTime() / 1000;
  let best: Sleep | null = null;
  let last: number | null = null;
  for (const [start, end] of spans) {
    if (last !== null && last >= evening && start <= latest && toLocalDateStr(new Date(start * 1000)) === day) {
      const hours = (start - last) / HOUR;
      if (hours >= 3 && hours <= 16 && hours > (best?.hours ?? 0)) best = { day, from: last, to: start, hours };
    }
    last = Math.max(last ?? 0, end);
  }
  return best;
}
