import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { changeNote } from "@/lib/notes/noteFiles";
import { toLocalDateStr } from "@/lib/utils";
import { errorText } from "@/modules/observatory/errorText";
import { importedNote } from "./importCsv";
import { editJob, EMPTY_JOB, jobSlug, type Job } from "./model";
import { createNote } from "./noteBody";
import { changeTracker } from "./skill";
import { cardKey, isEmptyPlan, jobStatusOf, planSync, readTracker, type Row, type RowPatch } from "./tracker";
import { plural } from "@/modules/observatory/model";

const noteOf = (row: Row, today: string) => {
  const status = jobStatusOf(row);
  const fields = { ...EMPTY_JOB, company: row.company, role: row.role, status, applied: row.date, last_contact: row.date, waiting_on: status === "applied" || status === "talking" ? ("them" as const) : ("" as const), url: row.url, source: row.source, imported: status };
  const notes = [row.notes, row.score !== null && `Score ${row.score}`, row.resume && `Resume: ${row.resume}`].filter(Boolean).join("\n");
  return { fields, content: importedNote({ fields, notes, skipped: false }, today) };
};

/** Finds rows again by what they are, because lines may have moved since the page read the file. */
export const patchByKey = (dir: string, patches: ReadonlyMap<string, RowPatch>) =>
  changeTracker(dir, (text) => new Map(readTracker(text).flatMap((row) => (patches.has(cardKey(row)) ? [[row.at, patches.get(cardKey(row))!] as const] : []))));

/** Keeps the tracker file and the job notes in step. `hold` stops it while something else writes both. */
export function useTrackerSync({ dir, rows, jobs, folder, paths, ready, refresh }: { dir: string; rows: Row[]; jobs: Job[]; folder: string; paths: Iterable<string>; ready: boolean; refresh: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(0);
  const tried = useRef("");
  const plan = useMemo(() => planSync(rows, jobs, toLocalDateStr()), [rows, jobs]);
  const same = isEmptyPlan(plan);
  const latest = useRef({ dir, rows, folder, paths, refresh });
  latest.current = { dir, rows, folder, paths, refresh };

  const hold = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    setBusy((n) => n + 1);
    try {
      return await work();
    } finally {
      await latest.current.refresh().catch(() => undefined);
      setBusy((n) => n - 1);
    }
  }, []);

  const signature = same ? "" : JSON.stringify([plan.create.map(cardKey), plan.jobs.map((j) => [j.job.path, j.fields]), [...plan.rows]]);
  const settled = same || tried.current === signature;

  useEffect(() => {
    if (!ready || busy || !signature || tried.current === signature) return;
    tried.current = signature;
    void hold(async () => {
      const { dir, rows, folder, paths } = latest.current;
      const today = toLocalDateStr();
      const used = [...paths];
      try {
        const patches = new Map([...plan.rows].map(([at, patch]) => [cardKey(rows.find((r) => r.at === at)!), patch]));
        if (patches.size) await patchByKey(dir, patches);
        for (const { job, fields } of plan.jobs) await changeNote(job.path, (raw) => editJob(raw, { fields }));
        for (const row of plan.create) {
          const { fields, content } = noteOf(row, today);
          used.push(await createNote(folder, jobSlug(fields), content, used));
        }
        if (plan.create.length) toast.success(`${plural(plan.create.length, "application")} added to your notes`, { description: "From the job folder's tracker." });
      } catch (err) {
        toast.error("Your notes and the tracker could not be matched", { description: errorText(err) });
      }
    });
  }, [ready, busy, signature, plan, hold]);

  return { busy: busy > 0, settled: settled && !busy, hold };
}
