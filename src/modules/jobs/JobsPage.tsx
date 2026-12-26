import { useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Compass, FileUp, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { useNow } from "@/hooks/useOrbitReview";
import { useShortcut } from "@/hooks/useShortcut";
import { createVaultNote } from "@/hooks/useVault";
import { changeNote, readNoteOrNull } from "@/lib/noteFiles";
import { undoToast } from "@/lib/undo";
import { toLocalDateStr } from "@/lib/utils";
import { trashVaultPath } from "@/lib/vaultNative";
import { errorText } from "@/modules/observatory/errorText";
import { ImportDialog, type CsvFile } from "./ImportDialog";
import { importedNote, readJobsCsv, type ImportPlan } from "./importCsv";
import { JobDetail } from "./JobDetail";
import { JobDialog } from "./JobDialog";
import { JobTracker } from "./JobTracker";
import { companyKey, mailLog, mailSuggestions, moveFields, type MailSuggestion } from "./fromMail";
import { MailSuggestions } from "./MailSuggestions";
import { editJob, jobNote, jobSlug, needs, type Job, type JobEdit, type JobFields, type Need } from "./model";
import { NeedsYou } from "./NeedsYou";
import { createNote } from "./noteBody";
import { VaultProblem } from "./shared";
import { useStored } from "./stored";
import { useJobMail, useJobs } from "./useJobs";
import { useMailUpdates } from "./useMailUpdates";
import { useNoteActions } from "./useNoteActions";

type Open = { kind: "new" } | { kind: "edit" | "detail"; path: string } | { kind: "import"; file: CsvFile } | null;

const KEEP_DISMISSED = 300;
const NEW_FORM = "luma-jobs-form:new";

export default function JobsPage() {
  const { jobs, paths, folder, loading, error } = useJobs();
  const mail = useJobMail();
  const now = useNow();
  const actions = useNoteActions();
  const { run, change } = actions;
  const [open, setOpen] = useState<Open>(null);
  const [query, setQuery] = useState("");
  const [dismissed, setDismissed] = useStored<string[]>("luma-jobs-dismissed", []);
  const [deleted, setDeleted] = useStored<string[]>("luma-jobs-deleted", []);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const ready = !loading && !error;
  useShortcut("voyage.new", () => setOpen({ kind: "new" }), ready);
  useShortcut("voyage.search", () => searchRef.current?.select(), ready);

  const due = useMemo(() => needs(jobs, now), [jobs, now]);
  const suggestions = useMemo(() => (ready ? mailSuggestions(mail, jobs, dismissed, deleted) : []), [ready, mail, jobs, dismissed, deleted]);
  const handled = (ids: string[]) => setDismissed((d) => [...d, ...ids].slice(-KEEP_DISMISSED));
  useMailUpdates({ found: suggestions, folder, paths, onHandled: handled, actions });
  const unclear = suggestions.filter((s) => s.jobs.length > 1);
  const shown = open && "path" in open ? jobs.find((j) => j.path === open.path) : undefined;
  const active = jobs.filter((j) => j.status !== "closed").length;

  const guard = async (work: () => Promise<unknown>) => {
    setBusy(true);
    await work();
    setBusy(false);
  };

  const add = async (fields: JobFields): Promise<boolean> => {
    const path = await run("Could not add the application", () => createNote(folder, jobSlug(fields), jobNote(fields), paths));
    if (path) toast.success(`${fields.company} added`, { description: path });
    return !!path;
  };

  const save = async (job: Job, edit: JobEdit, done: string) => !!(await change(job.path, (raw) => editJob(raw, edit), done));

  const finish = (need: Need) => {
    const today = toLocalDateStr();
    const replied = { waiting_on: "them", last_contact: today } as const;
    const edits: Partial<Record<Need["kind"], JobEdit>> = {
      reply: { fields: { ...replied, next: "" }, log: need.job.next ? `Replied: ${need.job.next}` : "Replied" },
      next: { fields: { next: "", next_date: "", ...(need.job.waiting_on === "me" ? replied : {}) }, log: `Done: ${need.job.next || "next step"}` },
      follow: { fields: { last_contact: today }, log: "Followed up" },
    };
    void guard(() => save(need.job, edits[need.kind] ?? {}, `${need.job.company} updated`));
  };

  const remove = (job: Job) =>
    guard(async () => {
      const raw = await run("Could not delete the application", async () => {
        const before = await readNoteOrNull(job.path);
        await trashVaultPath(job.path);
        return before;
      });
      if (!raw) return;
      setOpen(null);
      const key = companyKey(job.company);
      setDeleted((d) => [...d.filter((k) => k !== key), key].slice(-KEEP_DISMISSED));
      undoToast(`${job.company} deleted`, () => {
        setDeleted((d) => d.filter((k) => k !== key));
        void run("Could not bring it back", () => createVaultNote({ path: job.path, content: raw.content, overwrite: false }));
      });
    });

  const pickFile = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    try {
      const read = readJobsCsv(await file.text());
      if (!read.jobs.length) throw new Error("No rows with a company were found");
      setOpen({ kind: "import", file: { name: file.name, ...read } });
    } catch (err) {
      toast.error("Could not read the file", { description: errorText(err) });
    }
  };

  const importAll = async ({ create, update }: Pick<ImportPlan, "create" | "update">, progress: (done: number) => void) => {
    let done = 0;
    const today = toLocalDateStr();
    const used = [...paths];
    const ok = await run("The import stopped early. Import the file again to finish it", async () => {
      for (const row of create) {
        used.push(await createNote(folder, jobSlug(row.fields), importedNote(row, today), used));
        progress(++done);
      }
      for (const { job, fields } of update) {
        await changeNote(job.path, (raw) => editJob(raw, { fields }));
        progress(++done);
      }
      return true;
    });
    if (ok) toast.success(`${done} ${done === 1 ? "application" : "applications"} imported`);
    return !!ok;
  };

  const moveFromMail = (s: MailSuggestion, job: Job) => void guard(() => save(job, { fields: moveFields(s), log: mailLog(s.item) }, `${job.company} updated`));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">The Voyage</h1>
          <p className="text-xs text-muted-foreground">{!ready ? "Your job hunt" : jobs.length ? `${active} open, ${due.length} need you` : "Nothing tracked yet"}</p>
        </div>
        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            <IconButton icon={FileUp} label="Import CSV" hint="Columns: date, company, role, url, status and more" onClick={() => fileRef.current?.click()} />
            <input ref={fileRef} type="file" accept=".csv,text/csv" aria-label="Import applications from a CSV file" className="sr-only" tabIndex={-1} onChange={(e) => void pickFile(e.target.files?.[0])} />
            <Button size="sm" onClick={() => setOpen({ kind: "new" })}>
              <Plus /> Add application
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <div aria-busy="true" aria-label="Loading applications" className="space-y-4">
          <div className="glass-card p-5">
            <SkeletonLines count={3} />
          </div>
          <div className="glass-card p-5">
            <SkeletonLines count={8} />
          </div>
        </div>
      ) : error ? (
        <VaultProblem error={error} what="Applications" />
      ) : (
        <>
          {jobs.length > 0 && <NeedsYou needs={due} now={now} busy={busy} onOpen={(n) => setOpen({ kind: "detail", path: n.job.path })} onDone={finish} />}
          <MailSuggestions items={unclear} now={now} busy={busy} onMove={moveFromMail} onDismiss={(s) => handled([s.item.id])} />
          {jobs.length > 0 ? (
            <JobTracker jobs={jobs} query={query} onQuery={setQuery} searchRef={searchRef} onOpen={(j) => setOpen({ kind: "detail", path: j.path })} />
          ) : (
            <div className="glass-card space-y-3 p-8 text-center">
              <Compass className="mx-auto h-8 w-8 text-primary" aria-hidden />
              <p className="text-sm font-semibold">Track your first application</p>
              <p className="mx-auto max-w-md text-xs text-muted-foreground">
                Each application is one note in <span className="break-all">{folder}</span>: who you spoke to, who owes a reply, the next step and your call notes. Add one by hand or import a CSV.
              </p>
            </div>
          )}
        </>
      )}

      <AnimatePresence>
        {open?.kind === "new" && ready && <JobDialog key={NEW_FORM} jobs={jobs} onSave={(fields) => add(fields)} onClose={() => setOpen(null)} />}
        {open?.kind === "edit" && shown && (
          <JobDialog key={`edit:${shown.path}`} job={shown} jobs={jobs} onSave={(_, fields) => save(shown, { fields }, "Application saved")} onClose={() => setOpen({ kind: "detail", path: shown.path })} />
        )}
        {open?.kind === "detail" && shown && (
          <JobDetail
            key={`detail:${shown.path}`}
            job={shown}
            mail={mail}
            onSave={(edit, done) => save(shown, edit, done)}
            onEdit={() => setOpen({ kind: "edit", path: shown.path })}
            onDelete={() => void remove(shown)}
            onClose={() => setOpen(null)}
          />
        )}
        {open?.kind === "import" && <ImportDialog key="import" file={open.file} jobs={jobs} onImport={importAll} onClose={() => setOpen(null)} />}
      </AnimatePresence>
    </div>
  );
}
