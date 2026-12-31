import { Fragment, memo, useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useAppActions, useLoadError, useTaskCategories, useTasks, type Task, type Priority } from "@/contexts/AppContext";
import { appUi } from "@/lib/appUi";
import { m, AnimatePresence } from "framer-motion";
import { Plus, Check, Trash2, LayoutList, Columns, Sun, CalendarDays, Infinity as InfinityIcon, X, Pencil, Repeat, AlertTriangle, CalendarClock, ChevronDown, StickyNote, AlarmClock } from "lucide-react";
import {
  cleanRepeat,
  describeRepeat,
  isTaskOverdue,
  ordinal,
  rescheduleToToday,
  toLocalDateStr,
  WEEKDAY_SHORT,
  type RepeatKind,
  type RepeatRule,
} from "@/lib/utils";
import { DateField, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { DialogTitle } from "@/components/ui/dialog";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { NumberInput } from "@/components/ui/number-input";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { useAppActivity } from "@/lib/appActivity";
import { withStartTime } from "@/lib/autoEndTime";
import {
  BOARD_ROWS,
  buildBoardColumns,
  CELL_PREVIEW,
  FOLDED_COLUMNS,
  OVERDUE_COLUMN_ID,
  planBoardDrop,
  type BoardTarget,
} from "@/lib/boardColumns";
import PomodoroTimer from "./PomodoroTimer";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { CategoryManagerButton } from "@/components/views/CategoryManager";
import { CapacityCard } from "./CapacityBar";
import { canNest, MAX_NOTES, nestTargets, splitByParent, subtaskProgress, taskDrag, type ChecklistItem } from "@/lib/subtasks";
import { NoteLinkButton, NoteNavigateContext, NotePicker } from "./TaskNoteLink";
import { TopicChips, TopicLinkControl } from "@/modules/observatory/TopicLinkControl";
import { TopicNavigateContext } from "@/modules/observatory/topicLinkIndex";
import { ChecklistEditor, ChildTaskRow, SubtaskChip } from "./TaskSubtasks";
import { SnoozeButton, SnoozeChip, UnsnoozeButton } from "./TaskSnooze";
import { canSnooze, ownSnoozed, snoozedSections, splitSnoozed } from "@/lib/snooze";
import { useChanged } from "@/hooks/useChanged";
import { useDraft } from "@/hooks/useDraft";
import { taskItem } from "@/lib/itemSources";
import { PageHints } from "@/components/links/Hints";
import { RelatedList } from "@/components/links/Related";
import { leaveWhen, useFormLeave, useOpened } from "@/lib/openItem";
import { useToday } from "@/hooks/useToday";
import { useShortcut } from "@/hooks/useShortcut";
import { DEFAULT_FILTERS, activeFilterCount, applyTaskView, matchesFilters, taskView, useTaskView } from "@/lib/taskView";
import { TaskSearch, TaskViewMenu } from "./TaskViewMenu";
import { CompletionCheck, StrikeText } from "./TaskCompletion";
import { useCompletionHold } from "@/hooks/useCompletionHold";
import type { TabId } from "@/components/layout/Navigation";
import { taskSelection, useTaskSelected } from "@/lib/taskSelection";
import { TaskBulkBar } from "./TaskBulkBar";
import { TaskRepeatHistory } from "./TaskRepeatHistory";
import { SomedayView, TodayView, UpcomingView } from "./TaskDayViews";
import { DateChip, EstimateChip, EstimatePicker, PriorityChip } from "./TaskQuickEdit";

const NO_CHILDREN: Task[] = [];

/** Expanding or collapsing a task card: a short ease, no spring, so nothing bounces. */
const EXPAND_TRANSITION = { type: "tween", duration: 0.2, ease: [0.4, 0, 0.2, 1] } as const;
/**
 * A card fading in or out. Tweens too: framer's default spring on x/y
 * overshoots, which bounced every card at once when Sort & Filter added or
 * removed a batch of them.
 */
const CARD_TRANSITION = { type: "tween", duration: 0.16, ease: "easeOut" } as const;

/** Nesting by drag, shared by every card: whether a drop would nest, and doing it. */
type NestHandlers = {
  canNestInto: (childId: string, parentId: string) => boolean;
  nest: (childId: string, parentId: string) => void;
};

const priorityClass: Record<Priority, string> = { low: "priority-low", medium: "priority-medium", high: "priority-high", urgent: "priority-urgent" };
/** The Board's row labels. */
const priorityName: Record<Priority, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

const sameCell = (a: BoardTarget | null, b: BoardTarget) => a?.columnId === b.columnId && a.priority === b.priority;

// Memoised: an edit replaces only that task's object (and its parent's
// children list), so the other rows skip the re-render.
const TaskItem = memo(function TaskItem({
  task,
  subtasks = NO_CHILDREN,
  nesting,
  draggable,
  overdue,
  board,
  today,
}: {
  task: Task;
  subtasks?: Task[];
  nesting: NestHandlers;
  draggable?: boolean;
  overdue?: boolean;
  /** A Board card: the details stacked one per line, the actions along the foot. */
  board?: boolean;
  /** Today's date, live: a snoozed card wakes when it passes the snooze day. */
  today: string;
}) {
  const { updateTask, completeTask, deleteTask, rescheduleTasks } = useAppActions();
  const taskCategories = useTaskCategories();
  const { setEditingTask, setShowTaskForm } = appUi;
  const { still } = useAppActivity();
  const [expanded, setExpanded] = useState(false);
  // A Board card starts folded to its check and name; opening it shows the full card.
  const [open, setOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState(false);
  const selected = useTaskSelected(task.id);
  const cat = taskCategories.find((c) => c.id === task.categoryId);
  const repeatLabel = describeRepeat(task.repeat, task.startDate);
  const progress = subtaskProgress(task, subtasks);
  const snoozed = ownSnoozed(task, today);
  const toggle = (t: Task) => (t.completed ? updateTask(t.id, { completed: false }) : completeTask(t));
  // The card's own check holds a moment before saving, so its animation shows
  // before the card moves (src/hooks/useCompletionHold.ts).
  const { done, toggle: toggleSelf } = useCompletionHold({
    completed: task.completed,
    still,
    complete: () => completeTask(task),
    reopen: () => updateTask(task.id, { completed: false }),
  });
  const edit = (t: Task) => {
    setEditingTask(t);
    setShowTaskForm(true);
  };
  const toggleExpanded = () => setExpanded((v) => !v);
  // Folding a card closes its details too, so it reopens as the plain card.
  const toggleOpen = () => {
    if (open) setExpanded(false);
    setOpen(!open);
  };

  const check = (
    <CompletionCheck done={done} still={still} label={done ? `Reopen ${task.name}` : `Complete ${task.name}`} onToggle={toggleSelf} />
  );
  const name = (
    <p className="text-sm font-medium truncate">
      <StrikeText done={done} still={still}>{task.name}</StrikeText>
    </p>
  );
  const dates = <DateChip task={task} />;
  const priority = <PriorityChip task={task} />;
  const category = cat && (
    <span className="text-[11px] px-1.5 py-0.5 rounded-full truncate" style={{ background: `${cat.color}22`, color: cat.color }}>
      {cat.name}
    </span>
  );
  const estimate = task.estimateMinutes && <EstimateChip task={task} />;
  const repeat = repeatLabel && (
    <span className="text-[11px] text-muted-foreground flex items-center gap-0.5 min-w-0" title="Repeats">
      <Repeat className="w-2.5 h-2.5 shrink-0" /><span className="truncate">{repeatLabel}</span>
    </span>
  );
  const rescheduleButton = overdue && (
    <button
      onClick={() =>
        rescheduleTasks([{ id: task.id, updates: rescheduleToToday(task, toLocalDateStr()) }], `${task.name} moved to today`)
      }
      title="Reschedule to today"
      aria-label={`Reschedule ${task.name} to today`}
      className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-amber-300 hover:bg-amber-400/10 transition-colors shrink-0"
    >
      <CalendarClock className="w-3.5 h-3.5" />
      Today
    </button>
  );
  const expandButton = (
    <button
      onClick={toggleExpanded}
      aria-expanded={expanded}
      aria-label={expanded ? `Hide details of ${task.name}` : `Show details of ${task.name}`}
      className={`transition-[opacity,transform] text-muted-foreground hover:text-primary ${
        board || expanded || progress.total || task.notes ? "opacity-100" : "opacity-0 group-hover:opacity-100"
      } ${expanded ? "rotate-180" : ""}`}
    >
      <ChevronDown className="w-4 h-4" />
    </button>
  );
  const actions = (
    <>
      {snoozed ? <UnsnoozeButton task={task} /> : canSnooze(task) && <SnoozeButton task={task} today={today} />}
      <button onClick={() => edit(task)} aria-label={`Edit ${task.name}`} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-muted-foreground hover:text-primary">
        <Pencil className="w-4 h-4" />
      </button>
      <button onClick={() => deleteTask(task.id)} aria-label={`Delete ${task.name}`} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-muted-foreground hover:text-destructive">
        <Trash2 className="w-4 h-4" />
      </button>
    </>
  );
  const detailsPanel = (
    <AnimatePresence initial={false}>
      {expanded && (
        <m.div
          key="details"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={EXPAND_TRANSITION}
          className="overflow-hidden"
        >
          {/* Checklist rows and child tasks carry their own drags, which must
              not start a drag of the card around them. */}
          <div className={`pt-3 ${board ? "ml-[30px]" : "ml-8"} space-y-3 cursor-auto`} onDragStart={(e) => e.stopPropagation()}>
            {/* A Board card shows its notes in full above, in its notes line. */}
            {task.notes && !board && <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words select-text">{task.notes}</p>}
            <ChecklistEditor items={task.checklist ?? []} onChange={(checklist) => updateTask(task.id, { checklist })} />
            {task.repeat && <TaskRepeatHistory task={task} today={today} />}
            {subtasks.length > 0 && (
              <div className="space-y-0.5" role="group" aria-label="Subtasks">
                {subtasks.map((child) => (
                  <ChildTaskRow
                    key={child.id}
                    task={child}
                    onToggle={() => toggle(child)}
                    onEdit={() => edit(child)}
                    onPromote={() => updateTask(child.id, { parentId: undefined })}
                  />
                ))}
              </div>
            )}
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );

  return (
    <m.div
      // Position only, on a short tween: a size layout animation springs
      // (and overshoots) and stretches the card's content while it scales.
      // The details panel below grows its own height instead.
      layout="position"
      // On the Board a checked card flies to the Done column (and back).
      layoutId={board && !still ? `board-task-${task.id}` : undefined}
      transition={{ default: CARD_TRANSITION, layout: EXPAND_TRANSITION }}
      initial={{ opacity: 0, y: 8 }}
      // Dimmed by animation, not a class: the animated inline opacity would
      // override an opacity class.
      animate={{ opacity: done ? 0.5 : 1, y: 0 }}
      // A checked card in the List collapses out of the way, closing the gap
      // under it, rather than leaving a hole the rest then jump into.
      exit={
        still || board
          ? { opacity: 0, x: -20 }
          : { opacity: 0, height: 0, marginTop: 0, paddingTop: 0, paddingBottom: 0, transition: EXPAND_TRANSITION }
      }
      data-task-id={task.id}
      data-selected={selected || undefined}
      onMouseDown={(e: React.MouseEvent) => {
        if (e.shiftKey && !(e.target as HTMLElement).closest("input, textarea")) e.preventDefault();
      }}
      onClickCapture={(e: React.MouseEvent) => {
        if (!(e.ctrlKey || e.metaKey || e.shiftKey) || (e.target as HTMLElement).closest("input, textarea")) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          const cards = document.querySelectorAll<HTMLElement>("[data-task-id]");
          taskSelection.extendTo(task.id, Array.from(cards, (el) => el.dataset.taskId!));
        } else taskSelection.toggle(task.id);
      }}
      draggable={draggable}
      onDragStart={(e: Event) => {
        (e as DragEvent).dataTransfer?.setData("text/plain", task.id);
        taskDrag.id = task.id;
      }}
      onDragEnd={() => {
        taskDrag.id = null;
      }}
      // Dropping another task on this card nests it here, when that is
      // allowed; otherwise the drag carries on to the column or list behind.
      onDragOver={(e: React.DragEvent) => {
        if (!taskDrag.id || !nesting.canNestInto(taskDrag.id, task.id)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "link";
        setDropTarget(true);
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={(e: React.DragEvent) => {
        setDropTarget(false);
        const childId = taskDrag.id;
        if (!childId || !nesting.canNestInto(childId, task.id)) return;
        e.preventDefault();
        e.stopPropagation();
        nesting.nest(childId, task.id);
        taskDrag.id = null;
      }}
      className={`glass-card-hover ${board ? "px-3 py-2.5" : "p-4"} group overflow-hidden ${draggable ? "cursor-grab active:cursor-grabbing" : ""} ${
        dropTarget ? "ring-1 ring-primary/60 bg-primary/10" : selected ? "ring-1 ring-primary bg-primary/10" : ""
      }`}
    >
      {board ? (
        // Folded: the check and the name. Open: below them one line each, so
        // the narrow column stays readable: notes, dates, priority and
        // category, estimate and repeat, then the details toggle. The actions
        // sit along the foot.
        <>
          <div className="flex items-center gap-2.5">
            {check}
            <div className="flex-1 min-w-0 cursor-pointer" onClick={toggleOpen}>
              {name}
            </div>
            <button
              type="button"
              onClick={toggleOpen}
              aria-expanded={open}
              aria-label={open ? `Collapse ${task.name}` : `Expand ${task.name}`}
              className="shrink-0 text-muted-foreground hover:text-primary transition-colors"
            >
              <ChevronDown className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
          </div>
          <AnimatePresence initial={false}>
            {open && (
              <m.div
                key="card"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={EXPAND_TRANSITION}
                className="overflow-hidden"
              >
                <div className="ml-[30px] pt-1 space-y-1 cursor-pointer" onClick={toggleExpanded}>
                  {task.notes && (
                    <p className={`text-[11px] text-muted-foreground ${expanded ? "whitespace-pre-wrap break-words select-text" : "truncate"}`}>{task.notes}</p>
                  )}
                  <div className="flex">{dates}</div>
                  <div className="flex items-center gap-2 min-w-0">
                    {priority}
                    {category}
                  </div>
                  {task.notePath && (
                    <div className="flex">
                      <NoteLinkButton path={task.notePath} />
                    </div>
                  )}
                  <TopicChips kind="tasks" id={task.id} />
                  {(estimate || repeat) && (
                    <div className="flex items-center gap-2 min-w-0">
                      {estimate}
                      {repeat}
                    </div>
                  )}
                  {snoozed && (
                    <div className="flex">
                      <SnoozeChip task={task} today={today} />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={toggleExpanded}
                  aria-expanded={expanded}
                  aria-label={expanded ? `Hide details of ${task.name}` : `Show details of ${task.name}`}
                  className="mt-1.5 ml-[30px] flex w-[calc(100%-30px)] items-center gap-2 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                >
                  {progress.total ? <SubtaskChip {...progress} /> : <span>{expanded ? "Hide details" : "Details"}</span>}
                  <ChevronDown className={`ml-auto w-3.5 h-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
                </button>
                {detailsPanel}
                <div className="mt-2 pt-2 border-t border-border/40 flex items-center justify-end gap-3">
                  {rescheduleButton && <div className="mr-auto -ml-2">{rescheduleButton}</div>}
                  {actions}
                </div>
              </m.div>
            )}
          </AnimatePresence>
        </>
      ) : (
        <div className="flex items-center gap-3">
          {check}
          <div className="flex-1 min-w-0 cursor-pointer" onClick={toggleExpanded}>
            {name}
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {dates}
              {priority}
              {repeat}
              {category}
              {estimate}
              <SubtaskChip {...progress} />
              {snoozed && <SnoozeChip task={task} today={today} />}
              {task.notes && (
                <span className="text-muted-foreground" title="Has notes">
                  <StickyNote className="w-2.5 h-2.5" />
                </span>
              )}
              {task.notePath && <NoteLinkButton path={task.notePath} />}
            </div>
          </div>
          {rescheduleButton}
          {expandButton}
          {actions}
        </div>
      )}
      {!board && detailsPanel}
    </m.div>
  );
});

function KanbanBoard({
  tasks,
  childrenOf,
  nesting,
  today,
}: {
  tasks: Task[];
  childrenOf: Map<string, Task[]>;
  nesting: NestHandlers;
  today: string;
}) {
  const taskCategories = useTaskCategories();
  const { updateTask, completeTask, rescheduleTasks } = useAppActions();
  // The cell (column and priority row) a dragged card would land in.
  const [dragOver, setDragOver] = useState<BoardTarget | null>(null);
  // Cells showing every card rather than the first CELL_PREVIEW, by "column:priority".
  // Not saved: the Board remounts, and folds them again, on a Sort & Filter change.
  const [openCells, setOpenCells] = useState<ReadonlySet<string>>(() => new Set());
  const toggleCell = (key: string) =>
    setOpenCells((cur) => {
      const next = new Set(cur);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  // Overdue and Done start folded (FOLDED_COLUMNS); these are the ones opened.
  // Not saved either, like openCells.
  const [shownColumns, setShownColumns] = useState<ReadonlySet<string>>(() => new Set());
  const toggleColumn = (id: string) =>
    setShownColumns((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const isFolded = (id: string) => FOLDED_COLUMNS.includes(id) && !shownColumns.has(id);

  const columns = useMemo(() => buildBoardColumns(tasks, taskCategories, today), [tasks, taskCategories, today]);

  // Only task drags on this Board count; a checklist item being reordered is not one.
  const planFor = (taskId: string | null | undefined, target: BoardTarget) => {
    const task = taskId ? tasks.find((t) => t.id === taskId) : undefined;
    return task ? { task, plan: planBoardDrop(task, target, taskCategories, today) } : null;
  };

  const handleDragOver = (e: React.DragEvent, target: BoardTarget) => {
    // A cell takes the drop, and is outlined, only where it would change
    // something: never the card's own cell, nor Overdue for an on-time task.
    const drop = planFor(taskDrag.id, target);
    if (!drop || drop.plan.kind === "none") return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!sameCell(dragOver, target)) setDragOver(target);
  };

  const handleDrop = (e: React.DragEvent, target: BoardTarget) => {
    e.preventDefault();
    const drop = planFor(e.dataTransfer.getData("text/plain") || taskDrag.id, target);
    if (drop) {
      const { task, plan } = drop;
      if (plan.kind === "complete") {
        // The row's priority, and leaving a parent, are saved before the completion.
        if (plan.updates) updateTask(task.id, plan.updates);
        completeTask({ ...task, ...plan.updates });
      } else if (plan.kind === "update") {
        const where: string[] = [];
        const category = taskCategories.find((c) => c.id === target.columnId);
        if (category && (category.id !== task.categoryId || !plan.updates.priority)) where.push(category.name);
        if (plan.updates.priority) where.push(priorityName[plan.updates.priority]);
        rescheduleTasks([{ id: task.id, updates: plan.updates }], `${task.name} moved to ${where.join(" · ")}`);
      }
    }
    taskDrag.id = null;
    setDragOver(null);
  };

  const handleDragLeave = (e: React.DragEvent, target: BoardTarget) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragOver((cur) => (sameCell(cur, target) ? null : cur));
  };

  // The columns scroll sideways inside their own box; the Pomodoro panel sits
  // outside it (see TasksPage), so it stays put.
  // A grid: the column headers along the top, then one row per priority, each
  // under its own label. The row labels stick to the left edge as it scrolls.
  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid w-max min-w-full gap-x-4" style={{ gridTemplateColumns: `repeat(${columns.length}, 220px)` }}>
        {columns.map((col) => {
          const head = (
            <>
              <div className="w-2 h-2 rounded-full shrink-0" style={{ background: col.color }} />
              <p
                className={`text-xs uppercase tracking-widest transition-colors ${
                  dragOver?.columnId === col.id ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {col.label}
              </p>
              <span className="text-[11px] text-muted-foreground ml-auto">{col.tasks.length}</span>
            </>
          );
          if (!FOLDED_COLUMNS.includes(col.id)) {
            return (
              <div key={col.id} data-column={col.id} data-fade-unit className="flex items-center gap-2 px-3 pt-2">
                {head}
              </div>
            );
          }
          // Overdue and Done: the header opens and folds the column's cards.
          const folded = isFolded(col.id);
          return (
            <div key={col.id} data-column={col.id} data-fade-unit className="px-1.5 pt-2">
              <button
                type="button"
                onClick={() => toggleColumn(col.id)}
                aria-expanded={!folded}
                aria-label={folded ? `Show ${col.label} tasks` : `Hide ${col.label} tasks`}
                className="flex w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-secondary/40 transition-colors"
              >
                {head}
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform ${folded ? "-rotate-90" : ""}`}
                />
              </button>
            </div>
          );
        })}
        {BOARD_ROWS.map((priority) => (
          <Fragment key={priority}>
            <div data-row={priority} data-fade-unit className="col-span-full justify-self-start sticky left-0 flex items-center gap-2 px-3 pt-4 pb-1">
              <span
                className={`text-[11px] font-semibold uppercase tracking-widest ${priorityClass[priority]} ${
                  dragOver?.priority === priority ? "underline underline-offset-4" : ""
                }`}
              >
                {priorityName[priority]}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {columns.reduce((n, col) => n + col.rows[priority].length, 0)}
              </span>
            </div>
            {columns.map((col) => {
              const target = { columnId: col.id, priority };
              const lit = sameCell(dragOver, target);
              const key = `${col.id}:${priority}`;
              const cellTasks = col.rows[priority];
              const open = openCells.has(key);
              const folded = isFolded(col.id);
              const more = folded ? 0 : cellTasks.length - CELL_PREVIEW;
              // A folded column hides its cards; its cells still take drops.
              const shown = folded ? [] : open ? cellTasks : cellTasks.slice(0, CELL_PREVIEW);
              return (
                <div
                  key={col.id}
                  data-cell={key}
                  data-drop-target={lit || undefined}
                  onDragOver={(e) => handleDragOver(e, target)}
                  onDrop={(e) => handleDrop(e, target)}
                  onDragLeave={(e) => handleDragLeave(e, target)}
                  className={`min-h-[52px] rounded-xl p-1.5 space-y-2 transition-colors ${
                    lit ? "bg-primary/10 outline-dashed outline-2 -outline-offset-2 outline-primary/60" : ""
                  }`}
                >
                  <AnimatePresence initial={false}>
                    {shown.map((task) => (
                      <TaskItem
                        key={task.id}
                        task={task}
                        subtasks={childrenOf.get(task.id)}
                        nesting={nesting}
                        draggable
                        board
                        overdue={col.id === OVERDUE_COLUMN_ID}
                        today={today}
                      />
                    ))}
                  </AnimatePresence>
                  {folded && cellTasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleColumn(col.id)}
                      aria-label={`Show ${cellTasks.length} hidden ${priorityName[priority]} tasks in ${col.label}`}
                      className="w-full rounded-md px-2 py-1 text-left text-[11px] text-muted-foreground hover:text-foreground hover:bg-secondary/40 transition-colors"
                    >
                      {cellTasks.length} hidden
                    </button>
                  )}
                  {more > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleCell(key)}
                      aria-expanded={open}
                      aria-label={
                        open
                          ? `Show fewer ${priorityName[priority]} tasks in ${col.label}`
                          : `Show ${more} more ${priorityName[priority]} tasks in ${col.label}`
                      }
                      className="w-full rounded-md px-2 py-1 text-left text-[11px] text-muted-foreground hover:text-foreground hover:bg-secondary/40 transition-colors"
                    >
                      {open ? "Show less" : `… ${more} more`}
                    </button>
                  )}
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

type RepeatChoice = "none" | RepeatKind;

const repeatOptions: { value: RepeatChoice; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "days", label: "Every N days" },
  { value: "weekly", label: "Weekly on…" },
  { value: "monthly", label: "Monthly" },
  { value: "after", label: "N days after done" },
];

const weekdayOf = (dateStr: string) => new Date(`${dateStr}T12:00:00`).getDay();

/** Repeat editor state. Every field is kept, so switching kinds doesn't lose what was typed. */
function initialRepeat(rule: RepeatRule | undefined, startDate: string) {
  return {
    kind: (rule?.kind ?? "none") as RepeatChoice,
    every: rule && "every" in rule ? rule.every : 1,
    weekdays: rule?.kind === "weekly" ? rule.weekdays : [weekdayOf(startDate)],
  };
}

function buildRepeat(r: ReturnType<typeof initialRepeat>): RepeatRule | undefined {
  switch (r.kind) {
    case "none":
      return undefined;
    case "days":
    case "after":
      return cleanRepeat({ kind: r.kind, every: r.every });
    case "weekly":
      return cleanRepeat({ kind: "weekly", weekdays: r.weekdays });
    case "monthly":
      return { kind: "monthly" };
  }
}

/** "Subtask of" picker value for no parent. */
const NO_PARENT = "__none__";

export function TaskForm({ onClose, editingTask }: { onClose: () => void; editingTask?: Task | null }) {
  const { addTask, updateTask, rescheduleTasks } = useAppActions();
  const taskCategories = useTaskCategories();
  const tasks = useTasks();
  const today = toLocalDateStr();
  const { draft, saved: linkSent } = useDraft("task");
  const [repeat, setRepeat] = useState(() => initialRepeat(editingTask?.repeat, editingTask?.startDate || draft?.startDate || today));
  const [form, setForm] = useState({
    name: editingTask?.name || draft?.name || "",
    startDate: editingTask?.startDate || draft?.startDate || today,
    startTime: editingTask?.startTime || draft?.startTime || "09:00",
    endDate: editingTask?.endDate || draft?.endDate || today,
    endTime: editingTask?.endTime || draft?.endTime || "10:00",
    priority: (editingTask?.priority || "medium") as Priority,
    categoryId: editingTask?.categoryId || taskCategories[0]?.id || "",
  });
  const [estimate, setEstimate] = useState<number | undefined>(editingTask?.estimateMinutes);
  const [notes, setNotes] = useState(editingTask?.notes ?? draft?.notes ?? "");
  const [notePath, setNotePath] = useState(editingTask?.notePath);
  const [checklist, setChecklist] = useState<ChecklistItem[]>(editingTask?.checklist ?? []);
  const [parentId, setParentId] = useState(editingTask?.parentId ?? NO_PARENT);
  // A task with children of its own cannot be nested (one level deep).
  const hasChildren = !!editingTask && tasks.some((t) => t.parentId === editingTask.id);
  const parentOptions = useMemo(() => {
    const targets = nestTargets(editingTask?.id, tasks);
    // Keep the current parent listed even if it is now completed.
    const current = tasks.find((t) => t.id === editingTask?.parentId);
    if (current && !targets.includes(current)) targets.unshift(current);
    return [{ value: NO_PARENT, label: "None (top level)" }, ...targets.map((t) => ({ value: t.id, label: t.name }))];
  }, [editingTask, tasks]);

  const saving = useRef(false);
  const dirty = useChanged([form, repeat, estimate, notes, notePath, checklist, parentId]);
  const leave = leaveWhen(dirty, onClose);
  const item = editingTask ? taskItem(editingTask) : null;
  useOpened(item, leave);
  useFormLeave("task", leave);
  const submit = async () => {
    if (!form.name.trim() || saving.current) return;
    saving.current = true;
    let saved: boolean;
    const rule = buildRepeat(repeat);
    const details = {
      notes: notes.trim() ? notes : undefined,
      notePath,
      checklist: checklist.length ? checklist : undefined,
      parentId: parentId === NO_PARENT ? undefined : parentId,
    };
    if (editingTask) {
      // Always send repeat, undefined included: updateTask clears the repeat for it.
      // Same for estimateMinutes, notes, checklist and parentId: undefined clears them (notePath too).
      const updates = { ...form, ...details, repeat: rule, estimateMinutes: estimate, completed: editingTask.completed };
      // A date or time change gets an Undo that puts the whole edit back.
      const moved = (["startDate", "startTime", "endDate", "endTime"] as const).some((k) => form[k] !== editingTask[k]);
      saved = await (moved
        ? rescheduleTasks([{ id: editingTask.id, updates }], `${form.name} rescheduled`)
        : updateTask(editingTask.id, updates));
    } else {
      const id = await addTask({ ...form, ...details, completed: false, repeat: rule, estimateMinutes: estimate });
      saved = !!id;
      if (id) linkSent({ id, title: form.name });
    }
    saving.current = saved;
    if (saved) onClose();
  };

  return (
    <ModalDialog onClose={onClose} dirty={dirty} className="p-6 space-y-4 max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-lg tracking-normal">{editingTask ? "Edit Task" : "New Task"}</DialogTitle>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
        </div>
        <input
          data-autofocus
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="Task name..."
          className="w-full bg-secondary/50 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/50"
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <div className="space-y-2">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Start</label>
            <div className="flex gap-1">
              <DateField value={form.startDate} aria-label="Start date"
                onChange={(v) => setForm((f) => ({ ...f, startDate: v, endDate: f.endDate < v ? v : f.endDate }))}
                className="flex-1" />
              <TimeField value={form.startTime} aria-label="Start time"
                onChange={(v) => setForm((f) => withStartTime(f, v))}
                className="flex-1 px-2" />
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">End</label>
            <div className="flex gap-1">
              <DateField value={form.endDate} aria-label="End date" min={form.startDate}
                onChange={(v) => setForm((f) => ({ ...f, endDate: v }))}
                className="flex-1" />
              <TimeField value={form.endTime} aria-label="End time"
                onChange={(v) => setForm((f) => ({ ...f, endTime: v }))}
                className="flex-1 px-2" />
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <ThemedSelect value={form.priority} aria-label="Priority"
            onChange={(v) => setForm((f) => ({ ...f, priority: v as Priority }))}
            options={[
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
              { value: "urgent", label: "Urgent" },
            ]}
            className="flex-1" />
          <ThemedSelect value={form.categoryId} aria-label="Category"
            onChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}
            options={taskCategories.map((c) => ({ value: c.id, label: c.name, color: c.color }))}
            className="flex-1" />
        </div>
        <EstimatePicker value={estimate} onChange={setEstimate} />
        <div className="space-y-2">
          <ThemedSelect value={repeat.kind} aria-label="Repeat"
            onChange={(v) => setRepeat((r) => ({ ...r, kind: v as RepeatChoice }))}
            options={repeatOptions} />
          {(repeat.kind === "days" || repeat.kind === "after") && (
            <div className="flex items-center gap-2">
              <label className="text-xs text-muted-foreground">{repeat.kind === "days" ? "Every" : "Due"}</label>
              <NumberInput unstyled min={1} value={repeat.every} aria-label="Days"
                onChange={(e) => setRepeat((r) => ({ ...r, every: Math.max(1, parseInt(e.target.value) || 1) }))}
                className="w-16 bg-secondary/50 rounded-lg px-2 py-1.5 text-sm outline-none" />
              <span className="text-xs text-muted-foreground">
                {`day${repeat.every === 1 ? "" : "s"}`}{repeat.kind === "after" && " after it's done"}
              </span>
            </div>
          )}
          {repeat.kind === "weekly" && (
            <div className="flex gap-1" role="group" aria-label="Weekdays">
              {WEEKDAY_SHORT.map((label, day) => {
                const on = repeat.weekdays.includes(day);
                return (
                  <button key={label} type="button" aria-pressed={on} aria-label={label}
                    onClick={() => setRepeat((r) => ({
                      ...r,
                      weekdays: on ? r.weekdays.filter((d) => d !== day) : [...r.weekdays, day].sort((a, b) => a - b),
                    }))}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                      on ? "bg-primary text-primary-foreground" : "bg-secondary/50 text-muted-foreground hover:text-foreground"
                    }`}>
                    {label.slice(0, 2)}
                  </button>
                );
              })}
            </div>
          )}
          {repeat.kind === "weekly" && repeat.weekdays.length === 0 && (
            <p className="text-[11px] text-muted-foreground">Pick at least one day, or the task won't repeat.</p>
          )}
          {repeat.kind === "monthly" && (
            <p className="text-[11px] text-muted-foreground">
              On the {ordinal(Number(form.startDate.slice(8, 10)))} of each month
              {Number(form.startDate.slice(8, 10)) > 28 ? ", or the last day in shorter months" : ""}.
            </p>
          )}
          {repeat.kind === "after" && (
            <p className="text-[11px] text-muted-foreground">Completing it moves the task forward instead of closing it.</p>
          )}
        </div>
        <div>
          <label htmlFor="task-notes" className="text-xs text-muted-foreground mb-1 block">Notes</label>
          <textarea
            id="task-notes"
            value={notes}
            maxLength={MAX_NOTES}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Details, links, anything to remember…"
            className="w-full bg-secondary/50 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary/50 resize-y"
          />
        </div>
        <div>
          <p className="text-xs text-muted-foreground mb-1">Linked note</p>
          <NotePicker value={notePath} onChange={setNotePath} />
        </div>
        {editingTask && <TopicLinkControl kind="tasks" id={editingTask.id} />}
        {item && <RelatedList item={item} leave={leave} />}
        <div>
          <p className="text-xs text-muted-foreground mb-1">Checklist</p>
          <ChecklistEditor items={checklist} onChange={setChecklist} />
        </div>
        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Subtask of</label>
          {hasChildren ? (
            <p className="text-[11px] text-muted-foreground">This task has subtasks of its own, so it stays at the top level.</p>
          ) : (
            <ThemedSelect value={parentId} aria-label="Subtask of" onChange={setParentId} options={parentOptions} />
          )}
        </div>
        <button onClick={submit} className="w-full bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg py-2.5 text-sm font-medium transition-colors">
          {editingTask ? "Save Changes" : "Add Task"}
        </button>
    </ModalDialog>
  );
}

const VIEWS = [
  { id: "list", label: "List", Icon: LayoutList },
  { id: "kanban", label: "Board", Icon: Columns },
  { id: "today", label: "Today", Icon: Sun },
  { id: "upcoming", label: "Upcoming", Icon: CalendarDays },
  { id: "someday", label: "Someday", Icon: InfinityIcon },
] as const;
type View = (typeof VIEWS)[number]["id"];

/**
 * The drag-to-nest handlers. Stable across renders (they read the latest
 * tasks through a ref), so they never break TaskItem's memo.
 */
function useNesting(tasks: Task[]): NestHandlers {
  const { updateTask } = useAppActions();
  const latest = useRef(tasks);
  latest.current = tasks;
  const canNestInto = useCallback((childId: string, parentId: string) => canNest(childId, parentId, latest.current), []);
  const nest = useCallback((childId: string, parentId: string) => updateTask(childId, { parentId }), [updateTask]);
  return useMemo(() => ({ canNestInto, nest }), [canNestInto, nest]);
}

/**
 * Top-level tasks and each parent's children. A parent whose children are
 * the same task objects as last render keeps the same array, so its card
 * skips the re-render when some other task changes.
 */
function useSplitTasks(tasks: Task[]) {
  const previous = useRef(new Map<string, Task[]>());
  return useMemo(() => {
    const { top, children } = splitByParent(tasks);
    for (const [parentId, list] of children) {
      const old = previous.current.get(parentId);
      if (old && old.length === list.length && old.every((t, i) => t === list[i])) children.set(parentId, old);
    }
    previous.current = children;
    return { top, children };
  }, [tasks]);
}

/**
 * The collapsed "Snoozed (n)" section under the List and Board: dated snoozes
 * soonest first, then Someday. Opens and closes on the card's expand ease.
 */
/**
 * A "Show 3 completed" button over a list that stays folded away until it is
 * pressed. Opens and closes on the same ease as a card's details.
 */
function CollapsedGroup({
  id,
  label,
  icon,
  count,
  open,
  onToggle,
  children,
}: {
  id: string;
  label: string;
  icon: React.ReactNode;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-2">
      <button
        data-fade-unit
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        className="flex w-full items-center gap-2 px-1 py-1 rounded-md text-left text-muted-foreground hover:text-foreground transition-colors"
      >
        {icon}
        <h2 id={`${id}-heading`} className="text-xs uppercase tracking-widest">
          {open ? "Hide" : "Show"} {count} {label}
        </h2>
        <ChevronDown className={`ml-auto w-4 h-4 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            id={`${id}-list`}
            key={id}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={EXPAND_TRANSITION}
            className="overflow-hidden"
          >
            <div className="space-y-2 pb-1">{children}</div>
          </m.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function SnoozedSection({
  tasks,
  childrenOf,
  nesting,
  today,
}: {
  tasks: Task[];
  childrenOf: Map<string, Task[]>;
  nesting: NestHandlers;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const { dated, someday } = useMemo(() => snoozedSections(tasks), [tasks]);
  const card = (task: Task) => (
    <TaskItem key={task.id} task={task} subtasks={childrenOf.get(task.id)} nesting={nesting} today={today} />
  );
  return (
    <div className="mt-2">
      <CollapsedGroup
        id="snoozed"
        label="snoozed"
        icon={<AlarmClock className="w-3.5 h-3.5" />}
        count={dated.length + someday.length}
        open={open}
        onToggle={() => setOpen((v) => !v)}
      >
        <AnimatePresence initial={false}>{dated.map(card)}</AnimatePresence>
        {someday.length > 0 && (
          <>
            <p className="px-1 pt-2 text-[11px] uppercase tracking-widest text-muted-foreground">Someday</p>
            <AnimatePresence initial={false}>{someday.map(card)}</AnimatePresence>
          </>
        )}
      </CollapsedGroup>
    </div>
  );
}

/** Length of each half of the List/Board fade: out, then in. Matches .engine-view in index.css. */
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
  // (src/lib/taskView.ts) picks and orders the top-level tasks for both views.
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
      `Moved ${n} task${n === 1 ? "" : "s"} to today`,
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
          <CategoryManagerButton mode="task" iconOnly />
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
              see index.css), never on this wrapper: opacity on an ancestor of a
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
                        <button
                          onClick={rescheduleAll}
                          className="ml-auto flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-amber-300 hover:bg-amber-400/10 transition-colors"
                        >
                          <CalendarClock className="w-3.5 h-3.5" />
                          Move all to today
                        </button>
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
