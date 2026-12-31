import { ClipboardList, Mic } from "lucide-react";
import type { CardProps } from "@/components/cards/card";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { useNow } from "@/hooks/useOrbitReview";
import { useVaultNote } from "@/hooks/useVault";
import { errorText } from "@/modules/observatory/errorText";
import { Debrief } from "./Debrief";
import { JobFrame, upcoming } from "./JobCards";
import { editJob, needs, type Job, type JobEdit } from "./model";
import { formatWhen, section } from "./noteBody";
import { Prep } from "./Prep";
import { useJobMail, useJobs } from "./useJobs";
import { useNoteActions } from "./useNoteActions";

function useSave(job: Job) {
  const { change } = useNoteActions();
  return async (edit: JobEdit, done: string) => !!(await change(job.path, (raw) => editJob(raw, edit), done));
}

const Call = ({ job }: { job: Job }) => (
  <p data-private className="truncate text-sm">
    <span className="font-medium">{[job.company, job.role].filter(Boolean).join(" · ")}</span> <span className="text-muted-foreground">{formatWhen(job.call_at)}</span>
  </p>
);

function PrepFor({ job }: { job: Job }) {
  const note = useVaultNote(job.path);
  const mail = useJobMail();
  const save = useSave(job);
  const body = note.data?.content ?? "";
  return (
    <div data-no-drag className="space-y-4">
      <Call job={job} />
      {note.isLoading ? (
        <SkeletonLines count={6} />
      ) : note.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Could not read the note: {errorText(note.error)}
        </p>
      ) : (
        <Prep job={job} log={section(body, "Log")} prep={section(body, "Prep")} mail={mail} onSave={(edit) => save(edit, "Prep saved")} />
      )}
    </div>
  );
}

const CALL_MS = 60 * 60_000;

export function PrepCard(_: CardProps) {
  const { jobs } = useJobs();
  const now = useNow();
  const [job] = upcoming(jobs, new Date(now.getTime() - CALL_MS));
  return <JobFrame icon={ClipboardList}>{job ? <PrepFor key={job.path} job={job} /> : <p className="text-sm text-muted-foreground">No call is planned. Add a day and time to an application and its prep sheet shows here.</p>}</JobFrame>;
}

function DebriefFor({ job, more }: { job: Job; more: number }) {
  const save = useSave(job);
  return (
    <div data-no-drag className="space-y-4">
      <Call job={job} />
      <Debrief job={job} onSave={(edit) => save(edit, "Call notes saved")} />
      {more > 0 && <p className="text-xs text-muted-foreground">{more} more after this one</p>}
    </div>
  );
}

export function DebriefCard(_: CardProps) {
  const { jobs } = useJobs();
  const [need, ...rest] = needs(jobs, useNow()).filter((n) => n.kind === "debrief");
  return <JobFrame icon={Mic}>{need ? <DebriefFor key={need.job.path} job={need.job} more={rest.length} /> : <p className="text-sm text-muted-foreground">No call is waiting for notes.</p>}</JobFrame>;
}
