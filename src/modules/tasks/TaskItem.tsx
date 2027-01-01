import { memo, useState } from "react";
import { useAppActions, useTaskCategories, type Task, type Priority } from "@/contexts/AppContext";
import { appUi } from "@/lib/app/appUi";
import { m, AnimatePresence } from "framer-motion";
import { Trash2, Pencil, Repeat, CalendarClock, ChevronDown, StickyNote } from "lucide-react";
import { describeRepeat, rescheduleToToday, toLocalDateStr } from "@/lib/utils";
import { IconButton } from "@/components/ui/icon-button";
import { useAppActivity } from "@/lib/app/appActivity";
import { subtaskProgress, taskDrag } from "@/lib/tasks/subtasks";
import { NoteLinkButton } from "./TaskNoteLink";
import { TopicChips } from "@/modules/observatory/TopicLinkControl";
import { ChecklistEditor, ChildTaskRow, SubtaskChip } from "./TaskSubtasks";
import { SnoozeButton, SnoozeChip, UnsnoozeButton } from "./TaskSnooze";
import { canSnooze, ownSnoozed } from "@/lib/tasks/snooze";
import { CompletionCheck, StrikeText } from "./TaskCompletion";
import { useCompletionHold } from "@/hooks/useCompletionHold";
import { taskSelection, useTaskSelected } from "@/lib/tasks/taskSelection";
import { TaskRepeatHistory } from "./TaskRepeatHistory";
import { DateChip, EstimateChip, PriorityChip } from "./TaskQuickEdit";

const NO_CHILDREN: Task[] = [];

/** Expanding or collapsing a task card: a short ease, no spring, so nothing bounces. */
export const EXPAND_TRANSITION = { type: "tween", duration: 0.2, ease: [0.4, 0, 0.2, 1] } as const;
/**
 * A card fading in or out. Tweens too: framer's default spring on x/y
 * overshoots, which bounced every card at once when Sort & Filter added or
 * removed a batch of them.
 */
const CARD_TRANSITION = { type: "tween", duration: 0.16, ease: "easeOut" } as const;

/** Nesting by drag, shared by every card: whether a drop would nest, and doing it. */
export type NestHandlers = {
  canNestInto: (childId: string, parentId: string) => boolean;
  nest: (childId: string, parentId: string) => void;
};

export const priorityClass: Record<Priority, string> = { low: "priority-low", medium: "priority-medium", high: "priority-high", urgent: "priority-urgent" };

// Memoised: an edit replaces only that task's object (and its parent's
// children list), so the other rows skip the re-render.
export const TaskItem = memo(function TaskItem({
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
    <IconButton
      icon={CalendarClock}
      label={`Reschedule ${task.name} to today`}
      variant="ghost"
      small
      className="text-amber-300"
      onClick={() =>
        rescheduleTasks([{ id: task.id, updates: rescheduleToToday(task, toLocalDateStr()) }], `${task.name} moved to today`)
      }
    />
  );
  const expandButton = (
    <IconButton
      icon={ChevronDown}
      label={expanded ? `Hide details of ${task.name}` : `Show details of ${task.name}`}
      variant="ghost"
      small
      className={`${board || expanded || progress.total || task.notes ? "" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100"} ${expanded ? "rotate-180" : ""}`}
      onClick={toggleExpanded}
      aria-expanded={expanded}
    />
  );
  const actions = (
    <>
      {snoozed ? <UnsnoozeButton task={task} /> : canSnooze(task) && <SnoozeButton task={task} today={today} />}
      <IconButton
        icon={Pencil}
        label={`Edit ${task.name}`}
        variant="ghost"
        small
        className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        onClick={() => edit(task)}
      />
      <IconButton
        icon={Trash2}
        label={`Delete ${task.name}`}
        variant="ghost"
        small
        danger
        className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        onClick={() => deleteTask(task.id)}
      />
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
            <IconButton
              icon={ChevronDown}
              label={open ? `Collapse ${task.name}` : `Expand ${task.name}`}
              variant="ghost"
              small
              className={open ? "rotate-180" : undefined}
              onClick={toggleOpen}
              aria-expanded={open}
            />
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
