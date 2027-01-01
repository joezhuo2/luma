import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { changeNote, type NoteChange } from "@/lib/notes/noteFiles";
import { errorText } from "@/modules/observatory/errorText";
import { fieldsFromMail, fieldsFromRow, isRow, mailLog, moveFields, type MailSuggestion } from "./fromMail";
import { editJob, jobNote, jobSlug, type Job } from "./model";
import { addLog, createNote, localNow } from "./noteBody";
import type { NoteActions } from "./useNoteActions";

const taken = new Set<string>();

export const mailBody = (s: MailSuggestion, applied: string) => addLog("", mailLog(s.item), applied, localNow(new Date(s.item.receivedAt)).slice(11));

export async function applyMail(s: MailSuggestion, job: Job | undefined, folder: string, paths: Iterable<string>): Promise<NoteChange> {
  if (job && !isRow(job)) return changeNote(job.path, (raw) => editJob(raw, { fields: moveFields(s), log: mailLog(s.item) }));
  const fields = job ? fieldsFromRow(s, job) : fieldsFromMail(s);
  const after = jobNote(fields, mailBody(s, fields.applied));
  return { path: await createNote(folder, jobSlug(fields), after, paths), before: null, after };
}

const count = (n: number) => `${n} ${n === 1 ? "application" : "applications"}`;

/** Writes what the mail says into the job notes. A mail that fits several roles of a company is left for the page to ask about. */
export function useMailUpdates({ found, folder, paths, onHandled, actions }: { found: MailSuggestion[]; folder: string; paths: Iterable<string>; onHandled: (ids: string[]) => void; actions: NoteActions }) {
  const latest = useRef({ folder, paths, onHandled, actions });
  latest.current = { folder, paths, onHandled, actions };

  useEffect(() => {
    const next = found.filter((s) => s.jobs.length < 2 && !taken.has(s.item.id));
    if (!next.length) return;
    next.forEach((s) => taken.add(s.item.id));
    void (async () => {
      const { folder, paths, onHandled, actions } = latest.current;
      const done: { change: NoteChange; from: MailSuggestion }[] = [];
      let failed: unknown;
      for (const from of next) {
        try {
          done.push({ change: await applyMail(from, from.jobs[0], folder, paths), from });
        } catch (err) {
          failed ??= err;
        }
      }
      onHandled(done.map((d) => d.from.item.id));
      await actions.refresh();
      if (done.length < next.length) toast.error(`Could not update ${count(next.length - done.length)} from your mail`, { description: errorText(failed) });
      if (!done.length) return;
      actions.undoable(
        done.map((d) => d.change),
        `${count(done.length)} updated from your mail`,
        done.map((d) => d.from.company).join(", "),
      );
    })();
  }, [found]);
}

export const _resetMailUpdates = () => taken.clear();
