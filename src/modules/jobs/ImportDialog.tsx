import { useId, useMemo, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { planImport, type CsvJob, type ImportPlan } from "./importCsv";
import { JOB_LABEL, JOB_STATUSES, type Job } from "./model";

export interface CsvFile {
  name: string;
  jobs: CsvJob[];
  unreadable: number;
  repeated: number;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ImportDialog({ file, jobs, onImport, onClose }: { file: CsvFile; jobs: Job[]; onImport: (plan: Pick<ImportPlan, "create" | "update">, progress: (done: number) => void) => Promise<boolean>; onClose: () => void }) {
  const id = useId();
  const [known] = useState(jobs);
  const plan = useMemo(() => planImport(file.jobs, known), [file.jobs, known]);
  const [withSkipped, setWithSkipped] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const create = withSkipped ? [...plan.create, ...plan.skipped] : plan.create;
  const total = create.length + plan.update.length;
  const byStatus = JOB_STATUSES.map((s) => [s, create.filter((r) => r.fields.status === s).length] as const).filter(([, n]) => n > 0);

  const start = async () => {
    setDone(0);
    if (await onImport({ create, update: plan.update }, setDone)) onClose();
    else setDone(null);
  };

  const lines = [
    `${count(create.length, "new application")}${byStatus.length ? `: ${byStatus.map(([s, n]) => `${n} ${JOB_LABEL[s].toLowerCase()}`).join(", ")}` : ""}`,
    plan.update.length > 0 && `${count(plan.update.length, "tracked application")} with something new in the file. Statuses you changed by hand stay as they are.`,
    plan.same > 0 && `${count(plan.same, "application")} already tracked, left alone`,
    file.repeated > 0 && `${count(file.repeated, "repeated row")} joined with the same company and role`,
    file.unreadable > 0 && `${count(file.unreadable, "row")} without a company, left out`,
  ].filter(Boolean);

  return (
    <ModalDialog onClose={onClose} locked={done !== null} className="max-w-md space-y-4 p-5">
      <div className="min-w-0">
        <DialogPrimitive.Title className="text-base font-semibold">Import applications</DialogPrimitive.Title>
        <p className="truncate text-xs text-muted-foreground" title={file.name}>
          {file.name}
        </p>
      </div>
      <ul className="list-disc space-y-1 pl-4 text-sm">
        {lines.map((l) => (
          <li key={String(l)}>{l}</li>
        ))}
      </ul>
      {plan.skipped.length > 0 && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <label htmlFor={`${id}-skipped`}>Also bring in {count(plan.skipped.length, "job")} you skipped, as closed</label>
          <Switch id={`${id}-skipped`} checked={withSkipped} disabled={done !== null} onCheckedChange={setWithSkipped} />
        </div>
      )}
      {done !== null && (
        <div className="space-y-1" role="status">
          <Progress value={total ? (done / total) * 100 : 100} aria-label="Import progress" />
          <p className="text-xs text-muted-foreground">
            Writing note {Math.min(done + 1, total)} of {total}
          </p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose} disabled={done !== null}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => void start()} disabled={done !== null || total === 0}>
          {total === 0 ? "Nothing new to import" : `Import ${count(total, "application")}`}
        </Button>
      </div>
    </ModalDialog>
  );
}
