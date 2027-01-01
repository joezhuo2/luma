import { useEffect, useMemo, useState, useRef } from "react";
import { useAppActions, useLoadError, useTasks, type Task } from "@/contexts/AppContext";
import { appUi } from "@/lib/app/appUi";
import { AnimatePresence } from "framer-motion";
import {
  Plus,
  Check,
  LayoutList,
  Columns,
  Sun,
  CalendarDays,
  Infinity as InfinityIcon,
  AlertTriangle,
  CalendarClock,
} from "lucide-react";
import { isTaskOverdue, rescheduleToToday } from "@/lib/utils";
import { IconButton } from "@/components/ui/icon-button";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { useAppActivity } from "@/lib/app/appActivity";
import PomodoroTimer from "./PomodoroTimer";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { CategoryManagerButton } from "@/components/views/CategoryManager";
import { CapacityCard } from "./CapacityBar";
import { taskDrag } from "@/lib/tasks/subtasks";
import { NoteNavigateContext } from "./TaskNoteLink";
import { TopicNavigateContext } from "@/modules/observatory/topicLinkIndex";
import { snoozedSections, splitSnoozed } from "@/lib/tasks/snooze";
import { PageHints } from "@/components/links/Hints";
import { useToday } from "@/hooks/useToday";
import { useShortcut } from "@/hooks/useShortcut";
import { DEFAULT_FILTERS, activeFilterCount, applyTaskView, matchesFilters, taskView, useTaskView } from "@/lib/tasks/taskView";
import { TaskSearch, TaskViewMenu } from "./TaskViewMenu";
import type { TabId } from "@/components/layout/Navigation";
import { taskSelection } from "@/lib/tasks/taskSelection";
import { plural } from "@/lib/values";
import { TaskBulkBar } from "./TaskBulkBar";
import { SomedayView, TodayView, UpcomingView } from "./TaskDayViews";
import { KanbanBoard } from "./KanbanBoard";
import { CollapsedGroup, SnoozedSection } from "./TaskGroups";
import { TaskItem } from "./TaskItem";
import { useNesting, useSplitTasks } from "./useTaskLists";

export { TaskForm } from "./TaskForm";

const VIEWS = [
  { id: "list", label: "List", Icon: LayoutList },
  { id: "kanban", label: "Board", Icon: Columns },
  { id: "today", label: "Today", Icon: Sun },
  { id: "upcoming", label: "Upcoming", Icon: CalendarDays },
  { id: "someday", label: "Someday", Icon: InfinityIcon },
] as const;
type View = (typeof VIEWS)[number]["id"];

/** Length of each half of the List/Board fade: out, then in. Matches .engine-view in src/styles/engine.css. */
const VIEW_FADE_MS = 200;

export default function TasksPage({ onNavigate }: { onNavigate?: (tab: TabId) => void }) {
  const tasks = useTasks();
  const { updateTask, rescheduleTasks, reloadData } = useAppActions();
  const loadFailed = useLoadError();
  const { setShowTaskForm } = appUi;
  const nesting = useNesting(tasks);
  // Live, so snoozed tasks wake at midnight (or on focus) without a reload.
  const today = useToday();
  const { top: allTop, children: childrenOf } = useSplitTasks(tasks);
  // Snoozed tasks, and the children of snoozed parents, leave the List and
  // Board for the Snoozed section until they wake.
  const { top, snoozedTasks } = useMemo(() => {
    const { snoozed } = splitSnoozed(tasks, today);
    if (!snoozed.length) return { top: allTop, snoozedTasks: snoozed };
    const hidden = new Set(snoozed.map((t) => t.id));
    return { top: allTop.filter((t) => !hidden.has(t.id)), snoozedTasks: snoozed };
  }, [tasks, today, allTop]);
  const [unnestTarget, setUnnestTarget] = useState(false);
  // Held here, not in the list, which remounts on every Sort & Filter change.
  const [showCompleted, setShowCompleted] = useState(false);
  // `selected` lights the toggle at once; `view` is what's on screen, which
  // trails it by the fade-out.
  const [selected, setSelected] = useState<View>("list");
  const [view, setView] = useState<View>("list");
  const [fade, setFade] = useState<"out" | "in" | null>(null);
  const fadeTimer = useRef<number>();
  const { still } = useAppActivity();
  useEffect(() => () => window.clearTimeout(fadeTimer.current), []);
  useEffect(() => taskSelection.clear, []);

  const switchView = (next: View) => {
    if (next === selected) return;
    setSelected(next);
    window.clearTimeout(fadeTimer.current);
    if (still) {
      setView(next);
      setFade(null);
      return;
    }
    setFade("out");
    fadeTimer.current = window.setTimeout(() => {
      setView(next);
      setFade("in");
      fadeTimer.current = window.setTimeout(() => setFade(null), VIEW_FADE_MS);
    }, VIEW_FADE_MS);
  };

  useShortcut("engine.cycleView", () => switchView(VIEWS[(VIEWS.findIndex((v) => v.id === selected) + 1) % VIEWS.length].id));
  useShortcut("engine.newTask", () => setShowTaskForm(true));

  // Child tasks show inside their parent, not in the lists. Sort & Filter
  // (src/lib/tasks/taskView.ts) picks and orders the top-level tasks for both views.
  // `shownPrefs` is what's on screen: a change fades the list out, swaps it,
  // and fades it back in, like the List/Board switch. Reduced motion swaps at
  // once.
  const viewPrefs = useTaskView();
  const [shownPrefs, setShownPrefs] = useState(viewPrefs);
  const prefsTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(prefsTimer.current), []);
  useEffect(() => {
    if (viewPrefs === shownPrefs) return;
    window.clearTimeout(prefsTimer.current);
    if (still) {
      setShownPrefs(viewPrefs);
      return;
    }
    // Another change during the fade-out (typing a name) restarts the wait,
    // so the list swaps once, to the latest choice.
    setFade("out");
    prefsTimer.current = window.setTimeout(() => {
      setShownPrefs(viewPrefs);
      setFade("in");
      prefsTimer.current = window.setTimeout(() => setFade(null), VIEW_FADE_MS);
    }, VIEW_FADE_MS);
  }, [viewPrefs, shownPrefs, still]);
  const sortedTasks = useMemo(
    () => applyTaskView(top, shownPrefs, { today, childrenOf }),
    [top, shownPrefs, today, childrenOf],
  );
  const filtering = activeFilterCount(shownPrefs.filters) > 0;
  // The search also narrows snoozed tasks; the menu's filters leave them be.
  const searching = !!shownPrefs.filters.name;
  const shownSnoozed = useMemo(() => {
    const { name } = shownPrefs.filters;
    if (!name) return snoozedTasks;
    const { dated, someday } = snoozedSections(snoozedTasks);
    return [...dated, ...someday].filter((t) => matchesFilters(t, { ...DEFAULT_FILTERS, name }, { today, childrenOf }));
  }, [snoozedTasks, shownPrefs, today, childrenOf]);
  const someday = snoozedSections(shownSnoozed).someday;
  const noMatch = view === "someday" ? searching && !someday.length : filtering && !sortedTasks.length && !(searching && shownSnoozed.length);
  // A swap remounts the list, so no card runs an exit or layout animation:
  // those held the leaving cards' space, then slid the rest up while new ones
  // slid in, which read as a bounce.
  const viewKey = useMemo(() => JSON.stringify(shownPrefs), [shownPrefs]);
  // Overdue work gets its own group at the top of the list: oldest first by
  // default, otherwise in the chosen sort order.
  const overdueTasks = sortedTasks.filter((t) => isTaskOverdue(t, today));
  if (shownPrefs.sort.key === "default") overdueTasks.sort((a, b) => a.endDate.localeCompare(b.endDate));
  // Completed tasks fold away under a "Show n completed" button at the foot
  // of the List.
  const otherTasks = sortedTasks.filter((t) => !t.completed && !isTaskOverdue(t, today));
  const completedTasks = sortedTasks.filter((t) => t.completed);

  const rescheduleAll = () => {
    const n = overdueTasks.length;
    rescheduleTasks(
      overdueTasks.map((task) => ({ id: task.id, updates: rescheduleToToday(task, today) })),
      `Moved ${plural(n, "task")} to today`,
    );
  };

  const card = (task: Task, overdue?: boolean) => (
    <TaskItem key={task.id} task={task} subtasks={childrenOf.get(task.id)} nesting={nesting} overdue={overdue} today={today} />
  );

  // Dropping a child task anywhere on the list (not on a card) moves it back
  // to the top level.
  const draggedChild = () => {
    const id = taskDrag.id;
    return id ? tasks.find((t) => t.id === id && t.parentId) : undefined;
  };
  const listDropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (!draggedChild()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setUnnestTarget(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setUnnestTarget(false);
    },
    onDrop: (e: React.DragEvent) => {
      setUnnestTarget(false);
      const child = draggedChild();
      if (!child) return;
      e.preventDefault();
      updateTask(child.id, { parentId: undefined });
      taskDrag.id = null;
    },
  };

  return (
    <NoteNavigateContext.Provider value={onNavigate}>
    <TopicNavigateContext.Provider value={onNavigate}>
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <GlideEffect className="flex glass-card p-0.5 rounded-lg [--cd-spring:cubic-bezier(0.2,0.8,0.2,1)] [--cd-glide-bg:hsl(var(--primary))] [--cd-glide-shadow:none] [--cd-glide-radius:0.375rem]">
          {VIEWS.map(({ id, label, Icon }) => (
            <button key={id} data-active={selected === id || undefined} onClick={() => switchView(id)} className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${selected === id ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              <Icon className="w-3.5 h-3.5 inline mr-1" />{label}
            </button>
          ))}
        </GlideEffect>
        <TaskSearch />
        <div className="flex items-center gap-2">
          <CategoryManagerButton mode="task" />
          <TaskViewMenu />
        </div>
        <HeaderActions section="engine" actions={[{ id: "new-task", icon: Plus, label: "Add Task", primary: true, onSelect: () => setShowTaskForm(true) }]} />
      </div>

      {/* The Board always shows the Pomodoro on the right (minmax(0, 1fr) lets
          the columns scroll instead of widening the page); the List hides it
          on narrow screens. */}
      <div className={`grid gap-4 ${view === "kanban" ? "grid-cols-[minmax(0,1fr)_260px]" : "grid-cols-1 lg:grid-cols-[1fr_260px]"}`}>
        <div className="space-y-4 min-w-0">
          <PageHints page="tasks" />
          <CapacityCard />
          <TaskBulkBar today={today} />
          {/* Switching List/Board fades the old view out, then the new one in;
              reduced motion (OS setting or performance mode) swaps at once. The
              fade runs on each glass card and header (data-fade on .engine-view,
              see src/styles/engine.css), never on this wrapper: opacity on an ancestor of a
              backdrop-filter cuts the blur off, and it snapped back when the
              fade ended. Rows already there when a view mounts skip their own
              fade-in (initial={false} on each AnimatePresence). New tasks still
              fade in. */}
          <div className="engine-view" data-fade={fade ?? undefined}>
            {loadFailed && tasks.length === 0 && (
              <p role="alert" className="glass-card rounded-xl px-4 py-6 mb-4 text-center text-xs text-muted-foreground">
                Couldn't load tasks.{" "}
                <button onClick={reloadData} className="text-primary hover:underline">
                  Retry
                </button>
              </p>
            )}
            {noMatch && (
              <p data-fade-unit className="glass-card rounded-xl px-4 py-6 mb-4 text-center text-xs text-muted-foreground">
                No tasks match the filters.{" "}
                <button onClick={() => taskView.resetFilters()} className="text-primary hover:underline">
                  Reset filters
                </button>
              </p>
            )}
            {view === "list" ? (
              <div
                key={viewKey}
                {...listDropProps}
                className={`space-y-4 min-h-[120px] rounded-xl transition-colors ${unnestTarget ? "bg-primary/5 ring-1 ring-primary/20" : ""}`}
              >
                {overdueTasks.length > 0 && (
                  <section aria-labelledby="overdue-heading" className="space-y-2">
                    <div data-fade-unit className="flex items-center gap-2 px-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                      <h2 id="overdue-heading" className="text-xs uppercase tracking-widest text-amber-300">
                        Overdue
                      </h2>
                      <span className="text-[11px] text-muted-foreground">{overdueTasks.length}</span>
                      {overdueTasks.length > 1 && (
                        <IconButton icon={CalendarClock} label="Move all to today" variant="ghost" small className="ml-auto text-amber-300" onClick={rescheduleAll} />
                      )}
                    </div>
                    <AnimatePresence initial={false}>
                      {overdueTasks.map((task) => (
                        <TaskItem
                          key={task.id}
                          task={task}
                          subtasks={childrenOf.get(task.id)}
                          nesting={nesting}
                          draggable={!task.completed}
                          overdue
                          today={today}
                        />
                      ))}
                    </AnimatePresence>
                  </section>
                )}
                <div className="space-y-2">
                  <AnimatePresence initial={false}>
                    {otherTasks.map((task) => (
                      <TaskItem
                        key={task.id}
                        task={task}
                        subtasks={childrenOf.get(task.id)}
                        nesting={nesting}
                        draggable={!task.completed}
                        today={today}
                      />
                    ))}
                  </AnimatePresence>
                </div>
                <CollapsedGroup
                  id="completed"
                  label="completed"
                  icon={<Check className="w-3.5 h-3.5" />}
                  count={completedTasks.length}
                  open={showCompleted}
                  onToggle={() => setShowCompleted((v) => !v)}
                >
                  <AnimatePresence initial={false}>
                    {completedTasks.map((task) => (
                      <TaskItem key={task.id} task={task} subtasks={childrenOf.get(task.id)} nesting={nesting} today={today} />
                    ))}
                  </AnimatePresence>
                </CollapsedGroup>
              </div>
            ) : view === "kanban" ? (
              <KanbanBoard key={viewKey} tasks={sortedTasks} childrenOf={childrenOf} nesting={nesting} today={today} />
            ) : view === "today" ? (
              <TodayView key={viewKey} tasks={sortedTasks} today={today} card={card} />
            ) : view === "upcoming" ? (
              <UpcomingView key={viewKey} tasks={sortedTasks} today={today} card={card} />
            ) : (
              <SomedayView tasks={someday} card={card} searching={searching} />
            )}
            {view !== "someday" && <SnoozedSection tasks={shownSnoozed} childrenOf={childrenOf} nesting={nesting} today={today} />}
          </div>
        </div>
        <div className={view === "kanban" ? "" : "hidden lg:block"}>
          <PomodoroTimer />
        </div>
      </div>
    </div>
    </TopicNavigateContext.Provider>
    </NoteNavigateContext.Provider>
  );
}
