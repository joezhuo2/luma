import { jobCompany, newestFirst, type MailItem } from "@/lib/mail/mail";
import { toLocalDateStr } from "@/lib/utils";
import { EMPTY_JOB, type Job, type JobFields, type JobStatus, type Waiting } from "./model";

export interface MailSuggestion {
  item: MailItem;
  company: string;
  role: string;
  status: JobStatus;
  jobs: Job[];
}

const FROM_MAIL: Record<NonNullable<MailItem["jobStatus"]>, JobStatus> = { applied: "applied", interview: "talking", offer: "offer", rejected: "closed", update: "applied" };
const RANK: Record<JobStatus, number> = { idea: 0, applied: 1, talking: 2, offer: 3, closed: 4 };
const WAITING: Record<JobStatus, Waiting> = { idea: "", applied: "them", talking: "me", offer: "me", closed: "" };

export const companyKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(incorporated|inc|ltd|limited|llc|corp|corporation|gmbh|careers|recruiting)\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

const ROLE = /(?:application|applying|applied|apply)\s+(?:for|to)\s+(?:the\s+|our\s+)?(?:(?:position|role)\s+of\s+)?(.+?)(?:\s+(?:role|position|job|opportunity)\b|\s+(?:at|with)\s+|\s+[-–|]\s+|[:!?.]|$)/i;

export function roleFromSubject(subject: string, company: string): string {
  const role = ROLE.exec(subject)?.[1]?.trim() ?? "";
  return role.length > 100 || companyKey(role) === companyKey(company) ? "" : role;
}

export const mailDay = (item: MailItem) => toLocalDateStr(new Date(item.receivedAt));

function canMove(job: Job, status: JobStatus, day: string): boolean {
  const last = job.last_contact || job.applied;
  if (job.status === status) return false;
  if (job.status === "closed") return day > last;
  return RANK[status] > RANK[job.status] && day >= last;
}

/** Tracker rows not applied to yet, as jobs without a note, so a mail about one of them can move it. */
const ROW_PATH = "tracker:";
export const isRow = (job: Job) => job.path.startsWith(ROW_PATH);
export const openRows = (rows: { at: number; date: string; company: string; role: string; url: string; source: string; state: string }[]): Job[] =>
  rows.filter((r) => r.state === "found" || r.state === "prepared").map((r) => ({ ...EMPTY_JOB, path: `${ROW_PATH}${r.at}`, company: r.company, role: r.role, url: r.url, source: r.source, last_contact: r.date }));

export function mailSuggestions(items: MailItem[], jobs: Job[], dismissed: readonly string[], deleted: readonly string[] = [], open: Job[] = []): MailSuggestion[] {
  const byCompany = new Map<string, MailItem[]>();
  for (const item of newestFirst(items, "job")) {
    const key = companyKey(jobCompany(item));
    if (item.confident && key) byCompany.set(key, [...(byCompany.get(key) ?? []), item]);
  }
  const out: MailSuggestion[] = [];
  for (const [key, mails] of byCompany) {
    const staged = mails.find((m) => m.jobStatus && m.jobStatus !== "update");
    const item = staged ?? mails[0];
    if (dismissed.includes(item.id)) continue;
    const company = jobCompany(item);
    const status = FROM_MAIL[item.jobStatus ?? "update"];
    const text = `${item.subject} ${item.snippet}`.toLowerCase();
    const isNamed = (j: Job) => !!j.role && text.includes(j.role.toLowerCase());
    const noted = jobs.filter((j) => companyKey(j.company) === key);
    const known = [...noted, ...open.filter((j) => companyKey(j.company) === key && (!noted.length || isNamed(j)))];
    if (!known.length) {
      if (deleted.includes(key)) continue;
      out.push({ item, company, role: roleFromSubject(item.subject, company), status, jobs: [] });
      continue;
    }
    if (!staged) continue;
    const named = known.filter(isNamed);
    const movable = (named.length ? named : known).filter((j) => canMove(j, status, mailDay(item)));
    if (movable.length) out.push({ item, company, role: "", status, jobs: movable });
  }
  return out;
}

export const mailLog = (item: MailItem) => `Mail: ${item.subject || "(no subject)"}${item.url ? ` ([open](${item.url}))` : ""}`;

export function fieldsFromMail(s: MailSuggestion): JobFields {
  return { ...EMPTY_JOB, company: s.company, role: s.role, applied: mailDay(s.item), source: "mail", ...moveFields(s) };
}

export const fieldsFromRow = (s: MailSuggestion, row: Job): JobFields => ({ ...EMPTY_JOB, company: row.company, role: row.role, url: row.url, source: row.source, applied: mailDay(s.item), imported: "idea", ...moveFields(s) });

export const moveFields = (s: MailSuggestion): Pick<JobFields, "status" | "last_contact" | "waiting_on"> => ({
  status: s.status,
  last_contact: mailDay(s.item),
  waiting_on: WAITING[s.status],
});
