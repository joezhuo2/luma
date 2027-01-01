import { parseCsv, parseCsvDate } from "@/lib/finance/financeCsv";
import { companyKey } from "./fromMail";
import { jobKey, type Job, type JobFields, type JobStatus } from "./model";

export const STATES = ["found", "prepared", "submitted", "interviewing", "offer", "rejected", "ghosted", "skipped"] as const;
export type State = (typeof STATES)[number];
export const STATE_LABEL: Record<State, string> = { found: "Found", prepared: "Prepared", submitted: "Applied", interviewing: "Interviewing", offer: "Offer", rejected: "Rejected", ghosted: "No reply", skipped: "Skipped" };
export const ROUND_LABEL = ["No reply yet", "Screen or assessment", "Technical interview", "Final round", "Offer"];

const COLUMNS = ["date", "company", "role", "url", "source", "score", "status", "furthest_round", "resume", "notes"] as const;
type Column = (typeof COLUMNS)[number];
export type RowPatch = Partial<Record<Column, string>>;

export interface Row {
  at: number;
  date: string;
  company: string;
  role: string;
  url: string;
  source: string;
  score: number | null;
  state: State;
  round: number;
  resume: string;
  notes: string;
}

function records(text: string): string[] {
  const out: string[] = [];
  let quoted = false;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    else if (text[i] === "\n" && !quoted) {
      out.push(text.slice(from, i + 1));
      from = i + 1;
    }
  }
  return from < text.length ? [...out, text.slice(from)] : out;
}

const isBlank = (record: string) => !/[^\s,"]/.test(record);
const cellText = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

const SAID: [RegExp, State][] = [
  [/offer|accept/, "offer"],
  [/reject|declin|closed/, "rejected"],
  [/ghost|no reply/, "ghosted"],
  [/interview|screen|assess/, "interviewing"],
  [/submit|appl|sent/, "submitted"],
  [/prepar|ready/, "prepared"],
  [/skip|pass/, "skipped"],
];
const stateOf = (text: string): State => SAID.find(([re]) => re.test(text.toLowerCase()))?.[1] ?? "found";

export function readTracker(text: string): Row[] {
  const [head = [], ...lines] = parseCsv(text);
  const header = head.map((h) => h.toLowerCase());
  return lines.flatMap((line, at) => {
    const cell = (name: Column) => line[header.indexOf(name)] ?? "";
    if (!cell("company")) return [];
    const score = parseFloat(cell("score"));
    const round = Math.min(4, Math.max(0, Math.trunc(Number(cell("furthest_round"))) || 0));
    const state = stateOf(cell("status"));
    return {
      at,
      date: parseCsvDate(cell("date")) ?? "",
      company: cell("company"),
      role: cell("role"),
      url: cell("url"),
      source: cell("source"),
      score: Number.isFinite(score) ? score : null,
      state: state === "submitted" && round > 0 ? "interviewing" : state,
      round,
      resume: cell("resume"),
      notes: cell("notes"),
    };
  });
}

/** Changes the named cells of some rows and leaves every other line of the file as it was. */
export function patchRows(text: string, patches: ReadonlyMap<number, RowPatch>): string {
  const [head = [], ...lines] = parseCsv(text);
  const header = head.map((h) => h.toLowerCase());
  let at = -2;
  return records(text)
    .map((record) => {
      if (isBlank(record)) return record;
      at++;
      const patch = patches.get(at);
      const cells = lines[at];
      if (!patch || !cells) return record;
      const end = /\r?\n$/.exec(record)?.[0] ?? "";
      return header.map((name, i) => cellText(patch[name as Column] ?? cells[i] ?? "")).join(",") + end;
    })
    .join("");
}

export type Tab = "found" | "prepared" | "applied" | "interviews" | "offers" | "rejected" | "skipped";
const TAB_OF: Record<State, Tab> = { found: "found", prepared: "prepared", submitted: "applied", interviewing: "interviews", offer: "offers", rejected: "rejected", ghosted: "rejected", skipped: "skipped" };
export const tabOf = (card: Pick<Card, "state">): Tab => TAB_OF[card.state];

export interface Card extends Omit<Row, "at"> {
  key: string;
  row?: Row;
  job?: Job;
}

const SENT: readonly State[] = ["submitted", "interviewing", "offer", "rejected", "ghosted"];
export const isSent = (state: State) => SENT.includes(state);
const RANK: Record<State, number> = { skipped: 0, found: 1, prepared: 2, submitted: 3, ghosted: 4, rejected: 5, interviewing: 6, offer: 7 };
const JOB_RANK: Record<JobStatus, number> = { idea: 0, applied: 1, talking: 2, offer: 3, closed: 4 };
export const JOB_STATE: Record<JobStatus, State> = { idea: "found", applied: "submitted", talking: "interviewing", offer: "offer", closed: "rejected" };

export function jobStatusOf({ state }: Pick<Row, "state">): JobStatus {
  if (state === "submitted") return "applied";
  if (state === "interviewing") return "talking";
  if (state === "offer") return "offer";
  return state === "rejected" || state === "ghosted" ? "closed" : "idea";
}

const words = (role: string) => new Set(role.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []);
function alike(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  if (!x.size || !y.size) return true;
  return [...x].filter((w) => y.has(w)).length * 2 >= Math.min(x.size, y.size) + 1;
}

function byCompany<T extends { company: string }>(items: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(companyKey(item.company), [...(groups.get(companyKey(item.company)) ?? []), item]);
  return groups;
}

/** Pairs each job note with its tracker row: same company and role, same link, or the only one of its company that fits. */
export function pairUp(rows: Row[], jobs: Job[]): Map<string, Row> {
  const pairs = new Map<string, Row>();
  const taken = new Set<number>();
  const best = new Map<string, Row>();
  for (const row of rows) {
    const old = best.get(jobKey(row));
    if (!old || RANK[row.state] > RANK[old.state] || (row.state === old.state && row.date > old.date)) best.set(jobKey(row), row);
  }
  const pair = (job: Job, row: Row | undefined) => {
    if (!row || taken.has(row.at) || pairs.has(job.path)) return;
    pairs.set(job.path, row);
    taken.add(row.at);
  };
  for (const job of jobs) if (job.role) pair(job, best.get(jobKey(job)));
  const byUrl = new Map(rows.filter((r) => r.url).map((r) => [r.url, r]));
  for (const job of jobs) if (job.url) pair(job, byUrl.get(job.url));
  const jobsAt = byCompany(jobs.filter((j) => !pairs.has(j.path)));
  const rowsAt = byCompany(rows.filter((r) => isSent(r.state) && !taken.has(r.at)));
  for (const [company, [job, ...more]] of jobsAt) {
    const [row, ...others] = rowsAt.get(company) ?? [];
    if (company && row && !more.length && !others.length && alike(job.role, row.role)) pair(job, row);
  }
  return pairs;
}

const jobState = (job: Job, row?: Row): State => (row && jobStatusOf(row) === job.status ? row.state : row && !isSent(row.state) && job.status === "idea" ? row.state : JOB_STATE[job.status]);

export function makeCards(rows: Row[], jobs: Job[]): Card[] {
  const pairs = pairUp(rows, jobs);
  const jobOf = new Map([...pairs].map(([path, row]) => [row.at, jobs.find((j) => j.path === path)!]));
  const fromRows = rows.map((row): Card => {
    const job = jobOf.get(row.at);
    return { ...row, key: cardKey(row), row, job, state: job ? jobState(job, row) : row.state, role: row.role || (job?.role ?? ""), url: row.url || (job?.url ?? "") };
  });
  const alone = jobs
    .filter((j) => !pairs.has(j.path))
    .map((job): Card => ({ key: cardKey(job), job, date: job.applied || job.last_contact, company: job.company, role: job.role, url: job.url, source: job.source, score: null, state: JOB_STATE[job.status], round: 0, resume: "", notes: "" }));
  return [...fromRows, ...alone];
}

export const cardKey = (of: Pick<JobFields, "company" | "role" | "url">) => `${jobKey(of)}|${of.url}`;
export const cardName = (card: Pick<Card, "company" | "role">) => [card.company, card.role].filter(Boolean).join(", ");

export function sortCards(cards: Card[], tab: Tab): Card[] {
  const byScore = tab === "found" || tab === "skipped";
  const last = (c: Card) => c.job?.last_contact || c.date;
  return [...cards].sort((a, b) => (byScore ? (b.score ?? -1) - (a.score ?? -1) : 0) || last(b).localeCompare(last(a)) || a.company.localeCompare(b.company));
}

export interface SyncPlan {
  create: Row[];
  jobs: { job: Job; fields: Partial<JobFields> }[];
  rows: Map<number, RowPatch>;
}

export function rowPatch(row: Pick<Row, "state" | "round" | "date">, state: State, round: number, day: string): RowPatch {
  const reached = state === "offer" ? 4 : Math.max(row.round, round, state === "interviewing" ? 1 : 0);
  return {
    status: state,
    ...(reached !== row.round && { furthest_round: String(reached) }),
    ...(isSent(state) && !isSent(row.state) && day && { date: day }),
  };
}

/**
 * Works out what the tracker and the notes have to tell each other. `imported` on a note is the status both agreed on last,
 * so the side that moved since then wins. Without it, the side that is further along wins.
 */
export function planSync(rows: Row[], jobs: Job[], today: string): SyncPlan {
  const pairs = pairUp(rows, jobs);
  const paired = new Set([...pairs.values()].map((r) => r.at));
  const known = new Set([...pairs.values()].map(jobKey));
  const plan: SyncPlan = { create: [], jobs: [], rows: new Map() };
  for (const row of rows) {
    if (!isSent(row.state) || paired.has(row.at) || known.has(jobKey(row))) continue;
    known.add(jobKey(row));
    plan.create.push(row);
  }
  for (const job of jobs) {
    const row = pairs.get(job.path);
    if (!row) continue;
    const theirs = jobStatusOf(row);
    const fields: Partial<JobFields> = {};
    for (const key of ["role", "url", "source"] as const) if (!job[key] && row[key]) fields[key] = row[key];
    const skipped = row.state === "skipped" && job.status === "closed";
    if (theirs !== job.status && !skipped) {
      const rowMoved = job.imported === theirs ? false : job.imported === job.status ? true : JOB_RANK[theirs] > JOB_RANK[job.status];
      if (rowMoved) {
        fields.status = theirs;
        if (theirs === "closed" || theirs === "offer") fields.waiting_on = "";
      } else plan.rows.set(row.at, rowPatch(row, JOB_STATE[job.status], 0, job.applied || job.last_contact || today));
      fields.imported = rowMoved ? theirs : job.status;
    } else if (theirs === job.status && isSent(row.state) && job.imported !== theirs) fields.imported = theirs;
    if (Object.keys(fields).length) plan.jobs.push({ job, fields });
  }
  return plan;
}

export const isEmptyPlan = (plan: SyncPlan) => !plan.create.length && !plan.jobs.length && !plan.rows.size;

export function changedCards(before: string, after: string): Row[] {
  const seen = new Map(readTracker(before).map((r) => [cardKey(r), JSON.stringify({ ...r, at: 0 })]));
  return readTracker(after).filter((r) => seen.get(cardKey(r)) !== JSON.stringify({ ...r, at: 0 }));
}
