import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence } from "framer-motion";
import { ClipboardCheck, Compass, Eraser, FileSpreadsheet, FileUp, Loader2, Plus, Radar, Settings2, UserRoundSearch, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { useNow } from "@/hooks/useOrbitReview";
import { useShortcut } from "@/hooks/useShortcut";
import { createVaultNote } from "@/hooks/useVault";
import { appUi } from "@/lib/app/appUi";
import { isInstalled } from "@/lib/settings/installedModules";
import { changeNote, readNoteOrNull, undoNoteChange, type NoteChange } from "@/lib/notes/noteFiles";
import { undoToast } from "@/lib/app/undo";
import { toLocalDateStr } from "@/lib/utils";
import { trashVaultPath } from "@/lib/native/vaultNative";
import { VOYAGE_CHATS } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { chatsKey } from "@/modules/observatory/PastChats";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { CardControls } from "@/components/cards/CardControls";
import { PageHints } from "@/components/links/Hints";
import { useOpenRequest } from "@/lib/items/openItem";
import { CardGrid } from "@/components/cards/CardGrid";
import { Applications, type CardActions } from "./Applications";
import { VOYAGE_CARDS } from "./cards";
import { useVoyageRunning, voyageChat } from "./chatStore";
import { ImportDialog, type CsvFile } from "./ImportDialog";
import { importedNote, readJobsCsv, type ImportPlan } from "./importCsv";
import { NeedsCard, NextCard } from "./JobCards";
import { JobDetail } from "./JobDetail";
import { JobDialog } from "./JobDialog";
import { companyKey, mailSuggestions, openRows, type MailSuggestion } from "./fromMail";
import { MailSuggestions } from "./MailSuggestions";
import { editJob, jobNote, jobSlug, needs, type Job, type JobEdit, type JobFields, type Need } from "./model";
import { createNote } from "./noteBody";
import { PageCards, reveal, useRevealChat, type PageSlots } from "./pageCards";
import { SkillHint, VaultProblem } from "./shared";
import { sendResume, useSkill } from "./skill";
import { SkillSettings } from "./SkillSettings";
import { StateDialog, type StateChange } from "./StateDialog";
import { useStored } from "@/lib/data/stored";
import { cardKey, cardName, isSent, jobStatusOf, makeCards, readTracker, rowPatch, STATE_LABEL, tabOf, type Card, type RowPatch, type Tab } from "./tracker";
import { useJobMail, useJobs } from "./useJobs";
import { applyMail, useMailUpdates } from "./useMailUpdates";
import { useNoteActions } from "./useNoteActions";
import { patchByKey, useTrackerSync } from "./useTrackerSync";
import { VoyageChat } from "./VoyageChat";
import type { VoyageTab } from "./voyageTabs";
import { plural } from "@/modules/observatory/model";

type Open = { kind: "new" } | { kind: "edit" | "detail"; path: string } | { kind: "import"; file: CsvFile } | { kind: "state"; card: Card } | { kind: "settings" } | null;

const KEEP_DISMISSED = 300;
const NEW_FORM = "luna-jobs-form:new";
const SPOT_MS = 2500;
const MAX_RESUME = 8 * 1024 * 1024;

const COMMANDS: { command: string; label: string; hint: string; icon: LucideIcon }[] = [
  { command: "/search", label: "Search", hint: "Finds postings and scores how well you fit them", icon: Radar },
  { command: "/apply", label: "Apply", hint: "Tailors a resume and fills in the form for each of the best finds. You check and submit them", icon: ClipboardCheck },
  { command: "/sync-profile", label: "Sync profile", hint: "Reads GitHub, LinkedIn and your notes into your profile", icon: UserRoundSearch },
  { command: "/clear-cache", label: "Clear cache", hint: "Forgets postings not seen for the number of days in the settings", icon: Eraser },
];

const importPrompt = (path: string) => `Turn my resume at \`${path}\` into my new master resume.

1. Rewrite \`me/resume.tex\` with what that file says, word for word. Use the layout of the current \`me/resume.tex\`, or of \`me.example/resume.tex\` when there is none, with its \`%%BEGIN\` and \`%%END\` lines around every block.
2. Compile it and check that it is one page.
3. Add what \`me/profile.md\` lacks to it, tagged \`resume\`.

The old master is already kept in \`me/backups\`.`;

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("The file could not be read"));
    reader.readAsDataURL(file);
  });

const about = (card: Card) => [`${cardName(card)}${card.score === null ? "" : ` (score ${card.score})`}`, card.url, card.notes].filter(Boolean).join("\n");

export default function JobsPage() {
  const { jobs, paths, folder, loading, error } = useJobs();
  const mail = useJobMail();
  const now = useNow();
  const actions = useNoteActions();
  const { run, change } = actions;
  const client = useQueryClient();
  const navigate = useContext(NoteNavigateContext);
  const running = useVoyageRunning();
  const { files, loading: skillLoading, missing, error: skillError, refresh: refreshSkill } = useSkill();
  const [tab, setTab] = useStored<VoyageTab>("luna-jobs-tab", "applied");
  const [front, setFront] = useState<string | null>(null);
  const [spot, setSpot] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [query, setQuery] = useState("");
  const [dismissed, setDismissed] = useStored<string[]>("luna-jobs-dismissed", []);
  const [deleted, setDeleted] = useStored<string[]>("luna-jobs-deleted", []);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const resumeRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const ready = !loading && !error;
  useRevealChat(voyageChat, "jobs", VOYAGE_CARDS);
  useShortcut("voyage.new", () => setOpen({ kind: "new" }), ready);
  useShortcut("voyage.search", () => (searchRef.current ? searchRef.current.select() : reveal("jobs", VOYAGE_CARDS, "applications")), ready);

  const due = useMemo(() => needs(jobs, now), [jobs, now]);
  const rows = useMemo(() => readTracker(files?.tracker ?? ""), [files?.tracker]);
  const cards = useMemo(() => makeCards(rows, jobs), [rows, jobs]);
  const refresh = async () => void (await Promise.all([actions.refresh(), refreshSkill()]));
  const { settled, hold } = useTrackerSync({ dir: files?.dir ?? "", rows, jobs, folder, paths, ready: ready && !!files && !running, refresh });
  const calm = ready && !skillLoading && settled && !running;
  const suggestions = useMemo(() => (calm ? mailSuggestions(mail, jobs, dismissed, deleted, openRows(rows)) : []), [calm, mail, jobs, dismissed, deleted, rows]);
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
    if (path) {
      toast.success(`${fields.company} added`, { description: path });
      const card = makeCards(rows, [...jobs, { ...fields, path }]).find((c) => c.job?.path === path);
      if (card) point(card.key, tabOf(card));
    }
    return !!path;
  };

  useEffect(() => {
    if (!spot) return;
    const timer = window.setTimeout(() => setSpot(null), SPOT_MS);
    return () => window.clearTimeout(timer);
  }, [spot]);

  const pickTab = (next: VoyageTab) => {
    setFront(null);
    setTab(next);
  };

  const point = (key: string, place: Tab) => {
    setQuery("");
    setTab(place);
    setFront(key);
    setSpot(key);
  };

  const show = (key: string) => {
    const card = cards.find((c) => c.key === key);
    if (!card) return void toast.error("That posting is no longer in your tracker");
    reveal("jobs", VOYAGE_CARDS, "applications");
    point(key, tabOf(card));
  };

  useOpenRequest(
    "job",
    ({ id }) => {
      if (jobs.some((j) => j.path === id)) setOpen({ kind: "detail", path: id });
      else if (cards.some((c) => c.key === id)) show(id);
      else toast("That application no longer exists");
    },
    ready && !skillLoading,
  );

  const chatJob = { folder, onRan: refresh, onSaved: () => void client.invalidateQueries({ queryKey: chatsKey(VOYAGE_CHATS, folder) }) };
  const command = (text: string, title: string) => {
    if (files && !running) void voyageChat.run(chatJob, text, title);
  };

  const cardActions: CardActions = {
    open: (card) => card.job && setOpen({ kind: "detail", path: card.job.path }),
    mail: (card) => {
      if (!isInstalled("mail")) return void toast.error("Install The Courier in Settings, Packages to search your emails");
      appUi.setMailSearch(card.company);
      navigate?.("mail");
    },
    state: (card) => setOpen({ kind: "state", card }),
    ask: (card) => voyageChat.attach(about(card)),
  };

  const setState = async (card: Card, { state, round, day, note }: StateChange): Promise<boolean> => {
    const { row, job } = card;
    const undo: (() => Promise<unknown>)[] = [];
    const patchRow = (patch: RowPatch) => patchByKey(files!.dir, new Map([[cardKey(row!), patch]]));
    const ok = await run("Could not update the state", () =>
      hold(async () => {
        if (row) {
          const said = note && `${day || toLocalDateStr()}: ${note}`;
          await patchRow({ ...rowPatch(row, state, round, day), ...(isSent(state) && { furthest_round: String(round) }), ...(said && { notes: [row.notes, said].filter(Boolean).join(" ") }) });
          undo.push(() => patchRow({ status: row.state, furthest_round: String(row.round), date: row.date, notes: row.notes }));
        }
        if (!job) return true;
        const status = state === "skipped" ? "closed" : jobStatusOf({ state });
        const changed: NoteChange = await changeNote(job.path, (raw) =>
          editJob(raw, {
            fields: { status, imported: status, ...(isSent(state) && { last_contact: day, ...(!job.applied && { applied: day }) }), ...(status === "closed" ? { waiting_on: "" as const } : status === "applied" && { waiting_on: "them" as const }) },
            log: note || `State: ${STATE_LABEL[state]}`,
          }),
        );
        undo.push(() => undoNoteChange(changed));
        return true;
      }),
    );
    if (!ok) return false;
    undoToast(`${card.company}: ${STATE_LABEL[state]}`, () => void run("Could not undo that", () => hold(() => Promise.all(undo.map((u) => u())))));
    return true;
  };

  const pickResume = async (file: File | undefined) => {
    if (resumeRef.current) resumeRef.current.value = "";
    if (!file || !files) return;
    if (file.size > MAX_RESUME) return void toast.error("The resume is over 8 MB. Pick a smaller file");
    try {
      const { path, ready: done } = await sendResume(files.dir, file.name, await base64(file));
      if (done) toast.success("Master resume replaced", { description: "The old one is kept in me/backups." });
      else command(importPrompt(path), "Import resume");
      await refreshSkill();
    } catch (err) {
      toast.error("Could not import the resume", { description: errorText(err) });
    }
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
      const row = cards.find((c) => c.job?.path === job.path)?.row;
      const mark = async (patch: RowPatch) => void (row && files && (await patchByKey(files.dir, new Map([[cardKey(row), patch]]))));
      await run("Could not mark it as skipped in the tracker", () => hold(() => mark({ status: "skipped" })));
      const key = companyKey(job.company);
      setDeleted((d) => [...d.filter((k) => k !== key), key].slice(-KEEP_DISMISSED));
      undoToast(`${job.company} deleted`, () => {
        setDeleted((d) => d.filter((k) => k !== key));
        void run("Could not bring it back", () => hold(() => Promise.all([createVaultNote({ path: job.path, content: raw.content, overwrite: false }), mark({ status: row?.state })])));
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
    if (ok) toast.success(`${plural(done, "application")} imported`);
    return !!ok;
  };

  const moveFromMail = (s: MailSuggestion, job: Job) =>
    void guard(async () => {
      const moved = await run("Could not save the note", () => applyMail(s, job, folder, paths));
      if (moved) actions.undoable([moved], `${job.company} updated`);
    });

  const slots: PageSlots = {
    chat: (card) => (
      <VoyageChat
        {...card}
        folder={folder}
        ready={!!files}
        onRan={refresh}
        onOpen={(key) => show(key)}
        setup={missing ? <SkillHint /> : skillError ? <p role="alert" className="text-xs text-destructive">Your job folder could not be read. {errorText(skillError)}</p> : null}
      />
    ),
    needs: (card) => <NeedsCard {...card} busy={busy} onOpen={(n) => setOpen({ kind: "detail", path: n.job.path })} onDone={finish} />,
    next: (card) => <NextCard {...card} onOpen={(job) => setOpen({ kind: "detail", path: job.path })} />,
    applications: ({ settings }) => (
      <Applications
        settings={settings}
        notice={<MailSuggestions items={unclear} now={now} busy={busy} onMove={moveFromMail} onDismiss={(s) => handled([s.item.id])} />}
        cards={cards}
        profile={files?.profile ?? ""}
        tab={tab}
        onTab={pickTab}
        query={query}
        onQuery={(q) => {
          setFront(null);
          setQuery(q);
        }}
        searchRef={searchRef}
        front={front}
        spot={spot}
        actions={cardActions}
        welcome={
          <div className="m-auto space-y-3 text-center">
            <Compass className="mx-auto h-8 w-8 text-primary" aria-hidden />
            <p className="text-sm font-semibold">Track your first application</p>
            <p className="mx-auto max-w-md text-xs text-muted-foreground">
              Each application is one note in <span className="break-all">{folder}</span>. Press Search to find postings, add one by hand or import a CSV.
            </p>
          </div>
        }
      />
    ),
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">The Voyage</h1>
          <p className="text-xs text-muted-foreground">{!ready ? "Your job hunt" : cards.length ? `${active} open, ${due.length} need you` : "Nothing tracked yet"}</p>
        </div>
        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            {COMMANDS.map(({ command: text, label, hint, icon }) => (
              <IconButton
                key={text}
                icon={running ? Loader2 : icon}
                spinning={running}
                label={running ? "Claude is working in the chat" : label}
                aria-label={label}
                hint={running ? undefined : files ? hint : "Pick your job folder in Settings, The Voyage first"}
                aria-disabled={running || !files}
                className={running || !files ? "opacity-50" : ""}
                onClick={() => command(text, label)}
              />
            ))}
            <IconButton icon={FileUp} label="Import resume" hint="A .tex or .pdf that becomes your master resume" aria-disabled={running || !files} className={running || !files ? "opacity-50" : ""} onClick={() => !running && files && resumeRef.current?.click()} />
            <input ref={resumeRef} type="file" accept=".tex,.pdf,application/pdf" aria-label="Import your master resume" className="sr-only" tabIndex={-1} onChange={(e) => void pickResume(e.target.files?.[0])} />
            <IconButton icon={Settings2} label="Job search settings" aria-disabled={!files} className={files ? "" : "opacity-50"} onClick={() => files && setOpen({ kind: "settings" })} />
            <IconButton icon={FileSpreadsheet} label="Import CSV" hint="Columns: date, company, role, url, status and more" onClick={() => fileRef.current?.click()} />
            <input ref={fileRef} type="file" accept=".csv,text/csv" aria-label="Import applications from a CSV file" className="sr-only" tabIndex={-1} onChange={(e) => void pickFile(e.target.files?.[0])} />
            <Button size="sm" onClick={() => setOpen({ kind: "new" })}>
              <Plus /> Add application
            </Button>
            <CardControls page="jobs" cards={VOYAGE_CARDS} />
          </div>
        )}
      </div>

      <PageHints page="jobs" />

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
        <PageCards.Provider value={slots}>
          <CardGrid page="jobs" cards={VOYAGE_CARDS} />
        </PageCards.Provider>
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
        {open?.kind === "state" && <StateDialog key={`state:${open.card.key}`} card={open.card} onSave={(change) => setState(open.card, change)} onClose={() => setOpen(null)} />}
        {open?.kind === "settings" && files && <SkillSettings key="settings" files={files} hold={hold} onClose={() => setOpen(null)} />}
        {open?.kind === "import" && <ImportDialog key="import" file={open.file} jobs={jobs} onImport={importAll} onClose={() => setOpen(null)} />}
      </AnimatePresence>
    </div>
  );
}
