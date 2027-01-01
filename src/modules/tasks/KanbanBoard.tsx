import { Fragment, useMemo, useState } from "react";
import { useAppActions, useTaskCategories, type Task, type Priority } from "@/contexts/AppContext";
import { AnimatePresence } from "framer-motion";
import { ChevronDown } from "lucide-react";
import {
  BOARD_ROWS,
  buildBoardColumns,
  CELL_PREVIEW,
  FOLDED_COLUMNS,
  OVERDUE_COLUMN_ID,
  planBoardDrop,
  type BoardTarget,
} from "@/lib/tasks/boardColumns";
import { taskDrag } from "@/lib/tasks/subtasks";
import { type NestHandlers, TaskItem, priorityClass } from "./TaskItem";

/** The Board's row labels. */
const priorityName: Record<Priority, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

const sameCell = (a: BoardTarget | null, b: BoardTarget) => a?.columnId === b.columnId && a.priority === b.priority;

export function KanbanBoard({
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
