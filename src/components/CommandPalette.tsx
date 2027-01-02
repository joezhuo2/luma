import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { TradeCommands } from "@/components/palette/TradeCommands";
import { type Task, useAppActions, useFinancialCategories, useTaskCategories, useTasks, useTransactions } from "@/contexts/AppContext";
import { fuzzyRank, fuzzyScore } from "@/lib/search/fuzzy";
import { type PaletteCommand, parsePaletteCommand, readRecentCommands, recordRecentCommand } from "@/lib/search/paletteCommand";
import { quickTask } from "@/lib/search/quickCommand";
import { pomodoro } from "@/lib/tasks/pomodoro";
import { canSnooze, snoozeTitle, snoozeUpdates, UNSNOOZE } from "@/lib/tasks/snooze";
import { toast } from "@/lib/app/toast";
import { appUi } from "@/lib/app/appUi";
import { openEvent, openTask, openTransaction } from "@/lib/items/openItem";
import { targetsFor } from "@/lib/items/sendTo";
import type { BoxMode } from "@/lib/ai/oneBox";
import { toLocalDateStr, useDebouncedValue } from "@/lib/utils";
import { useVaultNotes } from "@/hooks/useVault";
import { useFinance } from "@/hooks/useFinance";
import { categorise } from "@/lib/finance/finance";
import type { TabId } from "@/components/layout/Navigation";
import { Command, CommandEmpty, CommandInput, CommandList, CommandSeparator } from "@/components/ui/command";
import { Search } from "lucide-react";
import { AnimatePresence, m } from "framer-motion";
import { isDesktop, openExternal, usesSidecar } from "@/lib/native/platform";
import { usePortalOcclusion } from "@/hooks/usePortal";
import { readRecents } from "@/lib/items/recents";
import { calendarWasConnected } from "@/hooks/useGoogleCalendar";
import { useNebulaSearchIndex } from "@/hooks/useHarness";
import { useInstalledModules } from "@/lib/settings/installedModules";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { mailWasConnected } from "@/lib/mail/mail";
import { GITHUB_LISTS, type GitHubList } from "@/lib/search/github";
import { GitHubCommands, GitHubLists } from "@/components/palette/GitHubCommands";
import { parseSearchFilters, searchMail, taskPasses, wantsType } from "@/lib/search/paletteSearch";
import { ITEM } from "@/components/palette/parts";
import { SettingsCommands } from "@/components/palette/SettingsCommands";
import { NestPicker, SnoozePicker, TaskResults } from "@/components/palette/TaskCommands";
import { RecentCommands, RunCommand } from "@/components/palette/RunCommand";
import { LogOrAskCommands, QuickAddNote, SendToCommands } from "@/components/palette/BoxCommands";
import { RecentItems } from "@/components/palette/RecentItems";
import { useEventSearch } from "@/components/palette/useEventSearch";
import { FreeSlotCommand } from "@/components/palette/FreeSlotCommand";
import { EventResults, MailResults, NoteResults, TransactionResults } from "@/components/palette/SearchResults";
import { NebulaResults, PromptCommands } from "@/components/palette/NebulaCommands";
import { AppCommands } from "@/components/palette/AppCommands";
import { AddTaskCommand, LogExpenseCommand, QuickActions } from "@/components/palette/QuickActions";

const ObservatoryCommands = lazy(() => import("@/modules/observatory/ObservatoryCommands").then((m) => ({ default: m.ObservatoryCommands })));

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: TabId) => void;
}

/**
 * The global search bar: an overlay over whichever tab is open. It renders
 * inside the page root (not portalled to <body>), so the page's theme tokens
 * reach it. Closes on Escape, a click outside the panel, or a picked result.
 */
export default function CommandPalette({ open, onClose, onNavigate }: CommandPaletteProps) {
  return <AnimatePresence>{open && <SearchOverlay onClose={onClose} onNavigate={onNavigate} />}</AnimatePresence>;
}

/** Mounted only while open, so every query and sub-mode starts fresh. */
function SearchOverlay({ onClose, onNavigate }: Omit<CommandPaletteProps, "open">) {
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { uninstalled } = useInstalledModules();
  const on = (id: TabId) => !uninstalled.includes(id);
  const tasksOn = on("tasks");
  const calendarOn = on("calendar");
  const financialsOn = on("financials");
  const archiveOn = on("archive");
  const nebulaOn = on("nebula");
  const mailOn = on("mail");
  const observatoryOn = on("observatory");
  const tasks = useTasks();
  const { updateTask, rescheduleTasks, addTask, addTransaction, completeTask } = useAppActions();
  // "Make subtask of…": the task being nested while the bar lists parents for it.
  const [nestPick, setNestChild] = useState<Task | null>(null);
  const nestChild = tasksOn ? nestPick : null;
  // "Snooze…": the task being snoozed while the bar lists the snooze picks.
  const [snoozePick, setSnoozeTask] = useState<Task | null>(null);
  const snoozeTask = tasksOn ? snoozePick : null;
  const [githubList, setGithubList] = useState<GitHubList | null>(null);
  const transactions = useTransactions();
  const taskCategories = useTaskCategories();
  const financialCategories = useFinancialCategories();
  const { rules } = useFinance();
  const { setSelectedNotePath, setShowQuickAdd, setQuickAddDraft, setShowEventForm } = appUi;

  // The Portal's native webview draws over all page content.
  usePortalOcclusion(true);

  // Focus waits a frame: after the desktop hotkey, Rust shows the window and
  // the webview may not have focus back yet. Focus goes back to where it was
  // on close, such as the Nebula's shell.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      if (previous?.isConnected && previous !== document.body) previous.focus();
    };
  }, []);

  const close = onClose;

  // Read once per open: the overlay remounts every time the bar opens.
  const [recents] = useState(readRecents);
  const [recentCommands] = useState(readRecentCommands);

  // ---------- Natural-language parsing ----------
  const addPrefix = search.toLowerCase().startsWith("add ");
  const logPrefix = search.toLowerCase().startsWith("log ");

  // ---------- Search existing data ----------
  const usable = (c: PaletteCommand<Task> | null) =>
    !c || (c.kind === "log" ? financialsOn : tasksOn && (c.kind !== "snooze" || canSnooze(c.task))) ? c : null;
  const command = usable(parsePaletteCommand(search, tasks, toLocalDateStr()));

  const filters = parseSearchFilters(search, toLocalDateStr());
  const text = filters.text;
  const searching = (text.length >= 2 || filters.active) && !addPrefix && !logPrefix && !command;
  const taskCategory = (t: Task) => taskCategories.find((c) => c.id === t.categoryId)?.name;
  const txCategory = (t: { categoryId: string }) => financialCategories.find((c) => c.id === t.categoryId)?.name;

  const filteredTasks =
    tasksOn && searching && wantsType(filters, "task")
      ? tasks.filter((t) => taskPasses(t, taskCategory(t), filters, toLocalDateStr()))
      : [];
  const matchedTasks = text
    ? fuzzyRank(text, filteredTasks, (t) => `${t.name} ${taskCategory(t) ?? ""} ${t.notes ?? ""} ${(t.checklist ?? []).map((i) => i.text).join(" ")}`)
    : [...filteredTasks].sort((a, b) => Number(a.completed) - Number(b.completed) || a.endDate.localeCompare(b.endDate));

  const filteredTransactions =
    financialsOn && searching && wantsType(filters, "transaction")
      ? transactions.filter((t) => !filters.tag || txCategory(t)?.toLowerCase().includes(filters.tag))
      : [];
  const matchedTransactions = text ? fuzzyRank(text, filteredTransactions, (t) => `${t.name} ${txCategory(t) ?? ""}`) : filteredTransactions;

  const { matchedEvents, slot } = useEventSearch({ search, filters, calendarOn, prefixed: addPrefix || logPrefix });

  const mailQuery = mailOn && !addPrefix && !logPrefix && wantsType(filters, "mail") ? text : "";
  const mailStatus = useMailStatus(mailQuery.length >= 2 && (!usesSidecar() || mailWasConnected()));
  const mailDigest = useMailDigest(mailQuery.length >= 2 ? mailStatus.data?.accounts : []);
  const matchedMail = searchMail(mailDigest.data?.items ?? [], mailQuery);

  // ---------- Search the Obsidian vault ----------
  const vaultQuery = !addPrefix && !logPrefix ? text : "";
  const debouncedVaultQuery = useDebouncedValue(vaultQuery, 250);
  const noteTag = filters.tag ?? undefined;
  const notesOn = archiveOn && wantsType(filters, "note") && (debouncedVaultQuery.length >= 2 || (!!noteTag && !addPrefix && !logPrefix));
  const { data: vaultData } = useVaultNotes({ q: debouncedVaultQuery, tag: noteTag, limit: 5 }, notesOn);
  const matchedNotes = notesOn ? (vaultData?.notes ?? []) : [];

  // ---------- Search Nebula chats (desktop) ----------
  const chatQuery = nebulaOn && vaultQuery.length >= 2 && wantsType(filters, "chat") ? vaultQuery : "";
  const nebulaIndex = useNebulaSearchIndex(chatQuery !== "");

  const plain = !addPrefix && !logPrefix && !filters.active && text.length >= 2;

  // ---------- Handlers ----------
  const handleNavigate = (tab: TabId) => {
    onNavigate(tab);
    close();
  };

  const handleQuickAdd = () => {
    // Seed the dialog with whatever was typed, minus the command prefixes.
    setQuickAddDraft(addPrefix || logPrefix ? "" : search.trim());
    close();
    setShowQuickAdd(true);
  };

  const handleOpenTask = (task: Task) => {
    close();
    openTask(task);
  };

  const handleOpenTransaction = (tx: (typeof transactions)[number]) => {
    close();
    openTransaction(tx);
  };

  const handleOpenNote = (notePath: string) => {
    setSelectedNotePath(notePath);
    handleNavigate("archive");
  };

  const handleOpenEvent = (event: { id: string; calendarId: string; startDate: string }) => {
    if (openEvent({ id: event.id, calendarId: event.calendarId, date: event.startDate })) handleNavigate("calendar");
    else close();
  };

  const handleOpenMail = (url: string) => {
    openExternal(url).catch(() => toast.error("Could not open the email"));
    close();
  };

  const clearSearch = () => {
    setSearch("");
    inputRef.current?.focus();
  };

  const startNesting = (task: Task) => {
    setNestChild(task);
    setSearch("");
    inputRef.current?.focus();
  };

  const handleNest = (parent: Task) => {
    if (!nestChild) return;
    updateTask(nestChild.id, { parentId: parent.id });
    toast.success(`${nestChild.name} is now a subtask of ${parent.name}`);
    close();
  };

  const handleUnnest = (task: Task) => {
    updateTask(task.id, { parentId: undefined });
    toast.success(`${task.name} moved to the top level`);
    close();
  };

  const startSnoozing = (task: Task) => {
    setSnoozeTask(task);
    setSearch("");
    inputRef.current?.focus();
  };

  const handleSnooze = (until: string | "someday") => {
    if (!snoozeTask) return;
    rescheduleTasks(
      [{ id: snoozeTask.id, updates: snoozeUpdates(until) }],
      snoozeTitle(snoozeTask.name, until, toLocalDateStr()),
    );
    close();
  };

  const runCommand = (c: PaletteCommand<Task>, text: string) => {
    const today = toLocalDateStr();
    if (c.kind === "add") {
      void addTask(quickTask(c.name, taskCategories[0]?.id ?? "", today)).then((id) => {
        if (id) toast.success(`Task added for today: ${c.name}`);
      });
      recordRecentCommand(text);
    } else if (c.kind === "log") {
      addTransaction({ name: c.name, amount: c.amount, type: "expense", categoryId: categorise(c.name, rules, transactions), date: today });
      toast.success(`Logged ${c.amount.toFixed(2)} for ${c.name}`);
      recordRecentCommand(text);
    } else if (c.kind === "complete") {
      completeTask(c.task);
    } else if (c.kind === "focus") {
      const state = pomodoro.getState();
      pomodoro.setTask({ id: c.task.id, title: c.task.name });
      if (state.phase === "break") pomodoro.reset();
      if (!pomodoro.getState().running) pomodoro.start();
      toast.success(`Focusing on ${c.task.name}`);
    } else if (c.until) {
      rescheduleTasks([{ id: c.task.id, updates: snoozeUpdates(c.until) }], snoozeTitle(c.task.name, c.until, today));
    } else {
      return startSnoozing(c.task);
    }
    close();
  };

  const handleRecentCommand = (text: string) => {
    const parsed = usable(parsePaletteCommand(text, tasks, toLocalDateStr()));
    if (parsed) return runCommand(parsed, text);
    setSearch(text);
    inputRef.current?.focus();
  };

  const handleUnsnooze = (task: Task) => {
    rescheduleTasks([{ id: task.id, updates: UNSNOOZE }], `${task.name} is back`);
    close();
  };

  const handleAddTask = () => {
    close();
    openTask(null);
  };

  const handleLogExpense = () => {
    close();
    openTransaction(null);
  };

  const handleAddEvent = () => {
    // The Horizon owns the event form, so flag the request and navigate there.
    setShowEventForm(true);
    handleNavigate("calendar");
  };

  const openBox = (mode: BoxMode) => {
    close();
    appUi.setOneBox({ mode, text });
  };

  const [opened] = useState(() => appUi.getState().opened);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const sendTargets = !opened || filters.active || addPrefix || logPrefix ? [] : targetsFor(opened.item, { calendar: calendarWasConnected() }).filter((t) => words.every((w) => `send to ${t.label}`.toLowerCase().includes(w)));

  const logOrAsk = <LogOrAskCommands text={text} onOpen={openBox} />;
  const quickAdd = <QuickAddNote text={vaultQuery} onSelect={handleQuickAdd} />;
  const leavePick = (leave: () => void) => () => {
    leave();
    setSearch("");
  };

  // ---------- Render ----------
  return (
    <div
      className="search-overlay fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label="Search"
      // Handled here, with focus in the bar, so Escape closes only the bar and
      // never also a page panel listening on the document underneath.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <m.div
        className="search-overlay-backdrop absolute inset-0"
        onMouseDown={close}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: 0.15 } }}
        exit={{ opacity: 0, transition: { duration: 0 } }}
      />
      <div className="search-overlay-panel relative mx-auto mt-[18vh] w-[min(640px,calc(100%-2rem))] rounded-xl overflow-hidden">
      <Command
        className="bg-transparent"
        filter={(value) => {
          // Vault notes are matched server-side (including on body text), Nebula
          // chats on their messages, and
          // Quick Add is always offered — neither can pass a local substring
          // test against the raw query, so they opt out of cmdk's filter.
          if (value === "quick-add-vault" || value.startsWith("one-box-") || value.startsWith("send-to-") || value === "free-slot" || value === "run-command" || value.startsWith("task-") || value.startsWith("tx-") || value.startsWith("note-") || value.startsWith("nebula-chat-") || value.startsWith("mail-") || value.startsWith("event-") || value.startsWith("obs-")) return 1;
          return text ? fuzzyScore(text, value) : filters.active ? 1 : 0;
        }}
      >
        {/* Search Input */}
        <div className="search-overlay-divider flex items-center gap-3 px-5 py-3 min-w-0 border-b">
          <Search className="w-5 h-5 text-muted-foreground/50 shrink-0" />
          <CommandInput
            ref={inputRef}
            value={search}
            onValueChange={setSearch}
            placeholder={
              nestChild
                ? `Make "${nestChild.name}" a subtask of…`
                : snoozeTask
                  ? `Snooze "${snoozeTask.name}" until…`
                  : githubList
                    ? `Filter ${GITHUB_LISTS[githubList].label.toLowerCase()}…`
                    : "Search anything, 'add …' or 'log …'"
            }
            wrapperClassName="border-0 px-0 flex-1 min-w-0"
            className="h-8 text-base bg-transparent border-0 outline-none placeholder:text-muted-foreground/40 focus:ring-0"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-md border px-2 py-0.5 text-[11px] text-muted-foreground font-medium tracking-wider shrink-0">
            ESC
          </kbd>
        </div>

              <CommandList className="max-h-[min(420px,60vh)] overflow-y-auto scrollbar-thin px-2 py-2">
                <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                  {nestChild ? "No task to nest it under." : snoozeTask ? "No matching snooze." : githubList ? "Nothing matches." : 'No results found. Try "add Buy milk" or "log 25 for Lunch".'}
                </CommandEmpty>

                {nestChild ? (
                  <NestPicker child={nestChild} tasks={tasks} onPick={handleNest} onCancel={leavePick(() => setNestChild(null))} />
                ) : snoozeTask ? (
                  <SnoozePicker task={snoozeTask} onPick={handleSnooze} onCancel={leavePick(() => setSnoozeTask(null))} />
                ) : githubList ? (
                  <GitHubCommands
                    list={githubList}
                    itemClass={ITEM}
                    tasksOn={tasksOn}
                    nebulaOn={nebulaOn}
                    onNavigate={onNavigate}
                    onClose={close}
                    onStep={clearSearch}
                    onBack={() => {
                      setGithubList(null);
                      clearSearch();
                    }}
                  />
                ) : (
                <>
                {slot && <FreeSlotCommand slot={slot} onClose={close} onNavigate={handleNavigate} />}

                {!search && (
                  <p className="px-3 py-3 text-sm text-muted-foreground">
                    Search for anything, or run a command: "complete …", "snooze … to friday", "focus on …", "toggle privacy". Narrow a search with filters: type:task due:&lt;7d #school.
                  </p>
                )}

                {command && <RunCommand command={command} onRun={() => runCommand(command, search)} />}

                {/* ── Settings shortcut (matched by cmdk's filter on `value`) ── */}
                {!addPrefix && !logPrefix && !filters.active && <SettingsCommands search={search} text={text} plain={plain} on={on} onNavigate={handleNavigate} onClose={close} />}

                {!search && recentCommands.length > 0 && <RecentCommands commands={recentCommands} onRun={handleRecentCommand} />}

                {opened && sendTargets.length > 0 && <SendToCommands opened={opened} targets={sendTargets} onClose={close} />}
                {search && !filters.active && !addPrefix && !logPrefix && logOrAsk}
                {search && !filters.active && archiveOn && quickAdd}

                {tasksOn && addPrefix && <AddTaskCommand onSelect={handleAddTask} />}
                {financialsOn && logPrefix && <LogExpenseCommand onSelect={handleLogExpense} />}

                {matchedTasks.length > 0 && (
                  <TaskResults matches={matchedTasks} tasks={tasks} onOpen={handleOpenTask} onNest={startNesting} onUnnest={handleUnnest} onSnooze={startSnoozing} onUnsnooze={handleUnsnooze} />
                )}
                {matchedTransactions.length > 0 && <TransactionResults matches={matchedTransactions} onOpen={handleOpenTransaction} />}

                {observatoryOn && !addPrefix && !logPrefix && (
                  <Suspense fallback={null}>
                    <ObservatoryCommands search={search} itemClass={ITEM} onNavigate={() => handleNavigate("observatory")} onClose={close} />
                  </Suspense>
                )}

                {matchedEvents.length > 0 && <EventResults matches={matchedEvents} onOpen={handleOpenEvent} />}
                {matchedMail.length > 0 && <MailResults matches={matchedMail} onOpen={handleOpenMail} />}
                {matchedNotes.length > 0 && <NoteResults matches={matchedNotes} onOpen={handleOpenNote} />}
                {nebulaOn && <NebulaResults index={nebulaIndex} query={chatQuery} onNavigate={handleNavigate} />}

                {plain && on("trades") && <TradeCommands text={text} itemClass={ITEM} onNavigate={() => handleNavigate("trades")} />}
                {plain && <AppCommands on={on} onNavigate={handleNavigate} />}
                {nebulaOn && isDesktop() && <PromptCommands onNavigate={handleNavigate} />}

                {/* ── Recently opened tasks, notes and events (empty search) ── */}
                {!search && <RecentItems recents={recents} on={on} onNote={handleOpenNote} onEvent={handleOpenEvent} onClose={close} />}

                {!search && (
                  <>
                    <CommandSeparator className="my-1" />
                    {logOrAsk}
                  </>
                )}

                {!search && archiveOn && (
                  <>
                    <CommandSeparator className="my-1" />
                    {quickAdd}
                  </>
                )}

                {!search && (tasksOn || financialsOn || calendarOn) && (
                  <QuickActions tasks={tasksOn} financials={financialsOn} calendar={calendarOn} onAddTask={handleAddTask} onLogExpense={handleLogExpense} onAddEvent={handleAddEvent} />
                )}

                {isDesktop() && !addPrefix && !logPrefix && !filters.active && (
                  <GitHubLists
                    onPick={(list) => {
                      setGithubList(list);
                      clearSearch();
                    }}
                  />
                )}
                </>
                )}
              </CommandList>

              {/* Footer */}
              <div className="search-overlay-divider flex items-center justify-between px-4 py-2 border-t text-[11px] text-muted-foreground">
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded border text-[11px]">↑↓</kbd>
                    navigate
                  </span>
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded border text-[11px]">↵</kbd>
                    select
                  </span>
                </div>
                <span className="search-overlay-brand font-medium text-xs">Luna</span>
              </div>
      </Command>
      </div>
    </div>
  );
}
