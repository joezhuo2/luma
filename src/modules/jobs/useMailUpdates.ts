import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { changeNote, undoNoteChange, type NoteChange } from "@/lib/noteFiles";
import { undoToast } from "@/lib/undo";
import { errorText } from "@/modules/observatory/errorText";
import { fieldsFromMail, mailLog, moveFields, type MailSuggestion } from "./fromMail";
import { editJob, jobNote, jobSlug } from "./model";
import { addLog, createNote, localNow } from "./noteBody";
import type { NoteActions } from "./useNoteActions";

const taken = new Set<string>();

export const mailBody = (s: MailSuggestion, applied: string) => addLog("", mailLog(s.item), applied, localNow(new Date(s.item.receivedAt)).slice(11));

async function apply(s: MailSuggestion, folder: string, paths: Iterable<string>): Promise<NoteChange> {
  if (s.jobs.length) return changeNote(s.jobs[0].path, (raw) => editJob(raw, { fields: moveFields(s), log: mailLog(s.item) }));
  const fields = fieldsFromMail(s);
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
          done.push({ change: await apply(from, folder, paths), from });
        } catch (err) {
          failed ??= err;
        }
      }
      onHandled(done.map((d) => d.from.item.id));
      await actions.refresh();
      if (done.length < next.length) toast.error(`Could not update ${count(next.length - done.length)} from your mail`, { description: errorText(failed) });
      if (!done.length) return;
      undoToast(
        `${count(done.length)} updated from your mail`,
        () =>
          void actions.run("Could not undo all of it", async () => {
            const undone = await Promise.allSettled(done.map((d) => undoNoteChange(d.change)));
            const bad = undone.find((r): r is PromiseRejectedResult => r.status === "rejected");
            if (bad) throw bad.reason;
          }),
        done.map((d) => d.from.company).join(", "),
      );
    })();
  }, [found]);
}

export const _resetMailUpdates = () => taken.clear();
