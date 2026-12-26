import { note, splitNote } from "@/lib/frontmatter";
import { addDays, toLocalDateStr } from "@/lib/utils";
import type { VaultNote } from "@/lib/vaultCore";
import { addLog, dayOf, formatWhen, localNow, plain, setSection, slug, timeOf } from "./noteBody";

export const JOB_STATUSES = ["offer", "talking", "applied", "idea", "closed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_LABEL: Record<JobStatus, string> = { idea: "Idea", applied: "Applied", talking: "Talking", offer: "Offer", closed: "Closed" };

export type Waiting = "" | "me" | "them";
export const WAITING_LABEL: Record<Waiting, string> = { "": "Nobody", me: "I owe a reply", them: "They owe a reply" };

export const FOLLOW_UP_DAYS = 7;
export const CALL_DAYS_AHEAD = 7;

export interface JobFields {
  company: string;
  role: string;
  status: JobStatus;
  contact: string;
  applied: string;
  last_contact: string;
  waiting_on: Waiting;
  next: string;
  next_date: string;
  call_at: string;
  url: string;
  source: string;
  imported: string;
}

export interface Job extends JobFields {
  path: string;
}

export const EMPTY_JOB: JobFields = {
  company: "",
  role: "",
  status: "idea",
  contact: "",
  applied: "",
  last_contact: "",
  waiting_on: "",
  next: "",
  next_date: "",
  call_at: "",
  url: "",
  source: "",
  imported: "",
};

const SYNONYMS: [RegExp, JobStatus][] = [
  [/reject|declin|withdr|skip|ghost|clos|expired|archiv|no longer/, "closed"],
  [/offer|accept/, "offer"],
  [/interview|talk|screen|assess|phone|onsite|on-site|\boa\b|round/, "talking"],
  [/appl|submit|sent|pending|waiting/, "applied"],
  [/found|prepar|idea|draft|saved|todo|to do|wish|interest/, "idea"],
];

export function toStatus(value: unknown): JobStatus {
  const text = plain(value).toLowerCase();
  if (!text) return "idea";
  return SYNONYMS.find(([re]) => re.test(text))?.[1] ?? "applied";
}

const toWaiting = (value: unknown): Waiting => {
  const text = plain(value).toLowerCase();
  return text === "me" || text === "them" ? text : "";
};

export function jobFrom(n: Pick<VaultNote, "path" | "title" | "status" | "frontmatter">): Job | null {
  const f = n.frontmatter;
  if (f.type !== "job") return null;
  return {
    path: n.path,
    company: plain(f.company) || n.title,
    role: plain(f.role),
    status: toStatus(n.status),
    contact: plain(f.contact),
    applied: dayOf(f.applied),
    last_contact: dayOf(f.last_contact),
    waiting_on: toWaiting(f.waiting_on),
    next: plain(f.next),
    next_date: dayOf(f.next_date),
    call_at: timeOf(f.call_at),
    url: plain(f.url),
    source: plain(f.source),
    imported: plain(f.imported),
  };
}

const blankToMissing = (fields: Partial<JobFields>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v === "" ? undefined : v]));

export const jobNote = (fields: JobFields, body = "") => note({ type: "job", ...blankToMissing(fields) }, body);

export const jobSlug = (job: Pick<JobFields, "company" | "role">) => slug(`${job.company} ${job.role}`);

export interface JobEdit {
  fields?: Partial<JobFields>;
  log?: string;
  prep?: string;
}

export function editJob(raw: string | null, { fields = {}, log, prep }: JobEdit, now = new Date()): string {
  if (raw === null) throw new Error("This note is no longer in your vault");
  const { data, body } = splitNote(raw);
  let text = body;
  if (log?.trim()) text = addLog(text, log, ...(localNow(now).split("T") as [string, string]));
  if (prep?.trim()) text = setSection(text, "Prep", prep);
  return note({ ...data, ...blankToMissing(fields) }, text);
}

export function changedFields(before: JobFields, after: JobFields): Partial<JobFields> {
  return Object.fromEntries((Object.keys(EMPTY_JOB) as (keyof JobFields)[]).filter((k) => before[k] !== after[k]).map((k) => [k, after[k]]));
}

const norm = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
export const jobKey = (job: Pick<JobFields, "company" | "role">) => `${norm(job.company)}|${norm(job.role)}`;

export type NeedKind = "call" | "debrief" | "reply" | "next" | "follow";

export interface Need {
  job: Job;
  kind: NeedKind;
  at: string;
}

const NEED_ORDER: NeedKind[] = ["call", "debrief", "reply", "next", "follow"];

export const daysSince = (day: string, today: string) => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);

export function needOf(job: Job, now: Date): Need | null {
  if (job.status === "closed") return null;
  const today = toLocalDateStr(now);
  const need = (kind: NeedKind, at: string): Need => ({ job, kind, at });
  if (job.call_at && job.call_at < localNow(now)) return need("debrief", job.call_at);
  if (job.call_at && job.call_at.slice(0, 10) <= addDays(today, CALL_DAYS_AHEAD)) return need("call", job.call_at);
  if (job.next_date && job.next_date <= today) return need("next", job.next_date);
  if (job.waiting_on === "me" && !job.next_date) return need("reply", job.last_contact);
  const last = job.last_contact || job.applied;
  if (job.waiting_on === "them" && last && daysSince(last, today) >= FOLLOW_UP_DAYS) return need("follow", last);
  return null;
}

export const needs = (jobs: Job[], now: Date): Need[] =>
  jobs
    .flatMap((j) => needOf(j, now) ?? [])
    .sort((a, b) => NEED_ORDER.indexOf(a.kind) - NEED_ORDER.indexOf(b.kind) || a.at.localeCompare(b.at) || a.job.company.localeCompare(b.job.company));

export function needText({ job, kind, at }: Need, now: Date): string {
  const today = toLocalDateStr(now);
  if (kind === "call") return `Call ${formatWhen(at)}`;
  if (kind === "debrief") return `How did the call on ${formatWhen(at)} go?`;
  if (kind === "reply") return job.next ? `You owe a reply: ${job.next}` : "You owe a reply";
  if (kind === "next") return `${job.next || "Next step"}${at < today ? `, ${daysSince(at, today)}d late` : ", today"}`;
  return `No reply in ${daysSince(at, today)} days`;
}

export function groupJobs(jobs: Job[], query: string): { status: JobStatus; jobs: Job[] }[] {
  const words = norm(query).split(" ").filter(Boolean);
  const hits = jobs.filter((j) => {
    const text = norm(`${j.company} ${j.role} ${j.contact} ${j.next} ${j.source} ${JOB_LABEL[j.status]}`);
    return words.every((w) => text.includes(w));
  });
  const recent = (j: Job) => j.last_contact || j.applied;
  return JOB_STATUSES.map((status) => ({
    status,
    jobs: hits.filter((j) => j.status === status).sort((a, b) => recent(b).localeCompare(recent(a)) || a.company.localeCompare(b.company)),
  })).filter((g) => g.jobs.length > 0);
}
