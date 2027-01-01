import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ExternalLink, FileText, Pencil, Trash2, X } from "lucide-react";
import { RelatedList } from "@/components/links/Related";
import { Markdown } from "@/components/Markdown";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { useVaultNote } from "@/hooks/useVault";
import { jobItem } from "@/lib/items/itemSources";
import { formatDay, type MailItem } from "@/lib/mail/mail";
import { leaveWhen, useOpened } from "@/lib/items/openItem";
import { isDesktop } from "@/lib/native/platform";
import { errorText } from "@/modules/observatory/errorText";
import { Debrief } from "./Debrief";
import { Prep } from "./Prep";
import { formatWhen, section } from "./noteBody";
import { SectionTitle } from "./shared";
import { openLink, PROSE, useOpenNote } from "./ui";
import { JOB_LABEL, WAITING_LABEL, type Job, type JobEdit } from "./model";

export function JobDetail({ job, mail, onSave, onEdit, onDelete, onClose }: { job: Job; mail: MailItem[]; onSave: (edit: JobEdit, done: string) => Promise<boolean>; onEdit: () => void; onDelete: () => void; onClose: () => void }) {
  const note = useVaultNote(job.path);
  const openNote = useOpenNote();
  const log = section(note.data?.content ?? "", "Log");
  const facts: [string, string][] = [
    ["Contact", job.contact],
    ["Reply", job.waiting_on && WAITING_LABEL[job.waiting_on]],
    ["Next step", [job.next, job.next_date && `by ${formatDay(job.next_date)}`].filter(Boolean).join(", ")],
    ["Call", job.call_at && formatWhen(job.call_at)],
    ["Applied", job.applied && formatDay(job.applied)],
    ["Last contact", job.last_contact && formatDay(job.last_contact)],
    ["Found through", job.source],
  ];
  const shown = facts.filter(([, v]) => v);
  const item = jobItem(job);
  const leave = leaveWhen(false, onClose);
  useOpened(item, leave);

  return (
    <ModalDialog onClose={onClose} className="flex max-h-[90dvh] max-w-3xl flex-col">
      <header className="flex items-start justify-between gap-3 p-5 pb-3">
        <div className="min-w-0">
          <DialogPrimitive.Title data-private className="break-words text-lg font-semibold">
            {job.company}
          </DialogPrimitive.Title>
          <p className="break-words text-sm text-muted-foreground">
            <span data-private>{job.role || "No role written down"}</span> · {JOB_LABEL[job.status]}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          <IconButton icon={Pencil} label="Edit" onClick={onEdit} />
          {job.url && <IconButton icon={ExternalLink} label="Open the posting" onClick={() => openLink(job.url)} />}
          <IconButton icon={FileText} label="Open the note" hint={job.path} onClick={() => openNote(job.path)} />
          {isDesktop() && <IconButton icon={Trash2} label="Delete" hint="Moves the note to the vault's trash" onClick={onDelete} />}
          <IconButton icon={X} label="Close" variant="ghost" onClick={onClose} />
        </div>
      </header>
      <div className="min-h-0 space-y-6 overflow-y-auto overscroll-contain px-5 pb-5 scrollbar-thin">
        {shown.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {shown.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd data-private className="min-w-0 break-words">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <RelatedList item={item} leave={leave} />
        <Debrief key={job.path} job={job} onSave={(edit) => onSave(edit, "Call notes saved")} />
        {note.isLoading ? (
          <SkeletonLines count={6} />
        ) : note.isError ? (
          <p role="alert" className="text-sm text-destructive">
            Could not read the note: {errorText(note.error)}
          </p>
        ) : (
          <>
            <Prep job={job} log={log} prep={section(note.data?.content ?? "", "Prep")} mail={mail} onSave={(edit) => onSave(edit, "Prep saved")} />
            <section className="space-y-2">
              <SectionTitle>Log</SectionTitle>
              {log ? (
                <div data-private className={PROSE}>
                  <Markdown>{log}</Markdown>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </ModalDialog>
  );
}
