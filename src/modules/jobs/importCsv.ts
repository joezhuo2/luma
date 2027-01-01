import { parseCsv, parseCsvDate } from "@/lib/finance/financeCsv";
import { addLog } from "./noteBody";
import { EMPTY_JOB, jobKey, jobNote, toStatus, type Job, type JobFields } from "./model";

export interface CsvJob {
  fields: JobFields;
  notes: string;
  skipped: boolean;
}

const RANK = { idea: 0, applied: 1, closed: 2, talking: 3, offer: 4 };

const better = (a: CsvJob, b: CsvJob) => {
  if (a.skipped !== b.skipped) return a.skipped ? b : a;
  const rank = RANK[a.fields.status] - RANK[b.fields.status];
  return rank > 0 || (rank === 0 && a.fields.applied > b.fields.applied) ? a : b;
};

export function readJobsCsv(text: string): { jobs: CsvJob[]; unreadable: number; repeated: number } {
  const [head = [], ...lines] = parseCsv(text);
  const header = head.map((h) => h.toLowerCase());
  if (!header.includes("company")) throw new Error("This file has no company column");
  const byKey = new Map<string, CsvJob>();
  let unreadable = 0;
  let repeated = 0;
  for (const line of lines) {
    const cell = (name: string) => line[header.indexOf(name)] ?? "";
    const company = cell("company");
    if (!company) {
      unreadable++;
      continue;
    }
    const given = toStatus(cell("status"));
    const status = given === "applied" && Number(cell("furthest_round")) > 0 ? "talking" : given;
    const date = parseCsvDate(cell("date")) ?? "";
    const sent = status !== "idea";
    const skipped = /skip/i.test(cell("status"));
    const job: CsvJob = {
      fields: {
        ...EMPTY_JOB,
        company,
        role: cell("role"),
        status,
        applied: sent && !skipped ? date : "",
        last_contact: sent && !skipped ? date : "",
        waiting_on: status === "applied" || status === "talking" ? "them" : "",
        url: cell("url"),
        source: cell("source"),
        imported: status,
      },
      notes: [cell("notes"), cell("score") && `Score ${cell("score")}`, cell("resume") && `Resume: ${cell("resume")}`].filter(Boolean).join("\n"),
      skipped,
    };
    const key = jobKey(job.fields);
    const seen = byKey.get(key);
    if (seen) repeated++;
    byKey.set(key, seen ? better(seen, job) : job);
  }
  return { jobs: [...byKey.values()], unreadable, repeated };
}

export interface ImportPlan {
  create: CsvJob[];
  skipped: CsvJob[];
  update: { job: Job; fields: Partial<JobFields> }[];
  same: number;
}

export function planImport(rows: CsvJob[], jobs: Job[]): ImportPlan {
  const known = new Map(jobs.map((j) => [jobKey(j), j]));
  const plan: ImportPlan = { create: [], skipped: [], update: [], same: 0 };
  for (const row of rows) {
    const job = known.get(jobKey(row.fields));
    if (!job) {
      (row.skipped ? plan.skipped : plan.create).push(row);
      continue;
    }
    const fields: Partial<JobFields> = {};
    for (const key of ["url", "source", "applied"] as const) if (!job[key] && row.fields[key]) fields[key] = row.fields[key];
    if (job.imported && job.status === job.imported && row.fields.status !== job.status) {
      fields.status = row.fields.status;
      fields.imported = row.fields.status;
      if (row.fields.status === "closed" || row.fields.status === "offer") fields.waiting_on = "";
    }
    if (Object.keys(fields).length) plan.update.push({ job, fields });
    else plan.same++;
  }
  return plan;
}

export const importedNote = (row: CsvJob, today: string) => jobNote(row.fields, row.notes ? addLog("", row.notes, row.fields.applied || today) : "");
