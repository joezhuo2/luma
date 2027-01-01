import { useCallback } from "react";
import { Check, ListTodo, Plus } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { type Priority, type Task, useAppActions, useAppLoading, useTasks } from "@/contexts/AppContext";
import { useToday } from "@/hooks/useToday";
import { appUi } from "@/lib/app/appUi";
import { PRIORITY_RANK, upcomingTasks } from "@/lib/tasks/homeTasks";
import { awakeTasks } from "@/lib/tasks/snooze";
import { splitByParent, subtaskProgress } from "@/lib/tasks/subtasks";
import { addDays, isTaskOverdue, taskFallsOnDate } from "@/lib/utils";
import { CapacityStrip, CapacityText } from "@/modules/tasks/CapacityBar";
import { SubtaskChip } from "@/modules/tasks/TaskSubtasks";
import { HomeCard, type HomeCardProps, homeSize } from "../HomeCard";
import { formatEventTime, shortDay } from "./dates";

const PRIORITY_CLASS: Record<Priority, string> = {
  low: "priority-low",
  medium: "priority-medium",
  high: "priority-high",
  urgent: "priority-urgent",
};

function formatUpcomingDay(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 86400000);
  if (days === 1) return "Tomorrow";
  if (days < 7) return shortDay(date);
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function EngineWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const tiny = w * h === 1;
  const { completeTask } = useAppActions();
  const { setEditingTask, setShowTaskForm } = appUi;
  const loading = useAppLoading();
  const today = useToday();

  const isOverdue = (t: Task) => isTaskOverdue(t, today);
  const selectRows = useCallback(
    (all: Task[]) => {
      const { top: tasks, children } = splitByParent(awakeTasks(all, today));
      const open = tasks
        .filter((t) => !t.completed && (taskFallsOnDate(t, today) || isTaskOverdue(t, today)))
        .sort((a, b) => {
          if (a.priority !== b.priority) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
          if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
          return a.startTime.localeCompare(b.startTime);
        });
      const upcoming = open.length > 0 ? [] : upcomingTasks(tasks, today);
      const week = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((day) => ({
        label: shortDay(day),
        value: tasks.filter((t) => !t.completed && taskFallsOnDate(t, day)).length,
      }));
      const progress: Record<string, { open: number; total: number }> = {};
      for (const task of [...open, ...upcoming.map((u) => u.task)]) {
        progress[task.id] = subtaskProgress(task, children.get(task.id));
      }
      return { open, upcoming, progress, week };
    },
    [today],
  );
  const { open: openTasks, upcoming, progress, week } = useTasks(selectRows);

  const showingUpcoming = openTasks.length === 0 && upcoming.length > 0;
  const rows: { task: Task; label: string }[] = showingUpcoming
    ? upcoming.map(({ task, date }) => ({ task, label: formatUpcomingDay(date, today) }))
    : openTasks.map((task) => ({ task, label: isOverdue(task) ? "Overdue" : task.startTime ? formatEventTime(task.startTime) : "" }));
  const counted = showingUpcoming ? `upcoming task${rows.length !== 1 ? "s" : ""}, today is clear` : `open task${rows.length !== 1 ? "s" : ""} today`;

  return (
    <HomeCard
      space="engine"
      image="engine"
      icon={ListTodo}
      onOpen={onClick}
      loading={loading}
      actions={
        <IconButton
          icon={Plus}
          variant="ghost"
          label="Add task"
          onClick={() => {
            setEditingTask(null);
            setShowTaskForm(true);
          }}
        />
      }
    >
      <CardSections
        w={w}
        h={h}
        max={max}
        top={
          <>
            {tiny ? (
              <div className="flex h-9 items-center gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={rows.length} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-muted-foreground">{counted}</p>
                  <CapacityText short />
                </div>
              </div>
            ) : (
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={rows.length} />
                <span className="truncate text-sm text-muted-foreground">{counted}</span>
              </p>
            )}
            <div className={tiny ? "mt-1" : "mt-2"}>
              <CapacityStrip compact={tiny} openTasks={openTasks} upcoming={showingUpcoming ? upcoming.map(({ task, date }) => ({ task, when: formatUpcomingDay(date, today) })) : undefined} />
            </div>
          </>
        }
        topPx={tiny ? 66 : 90}
        items={rows}
        more={!tiny}
        empty="All clear. Nothing left to run."
        row={({ task, label }) => (
          <CardLine
            key={task.id}
            icon={
              <GlassTip label="Complete task" tone="emerald" side="left">
                <button
                  type="button"
                  onClick={() => completeTask(task)}
                  aria-label={`Complete ${task.name}`}
                  className="group/check flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 border-muted-foreground/40 transition-colors hover:border-accent hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  <Check className="h-2.5 w-2.5 text-accent opacity-0 group-hover/check:opacity-100" />
                </button>
              </GlassTip>
            }
            end={
              <span className="flex items-center gap-2">
                {progress[task.id] && <SubtaskChip {...progress[task.id]} />}
                <span className={`font-semibold ${PRIORITY_CLASS[task.priority]}`}>{label}</span>
              </span>
            }
          >
            {task.name}
          </CardLine>
        )}
        extra={big && <CardBars label="Open tasks, next 7 days" bars={week} />}
      />
    </HomeCard>
  );
}
