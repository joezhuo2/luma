import { Button } from "@/components/ui/button";
import { AlarmClock, Check, Trash2, X } from "lucide-react";
import { useAppActions, useTaskCategories, useTasks, type Priority, type Task } from "@/contexts/AppContext";
import { IconButton } from "@/components/ui/icon-button";
import { ThemedSelect } from "@/components/ui/field-controls";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { PRIORITY_OPTIONS } from "@/lib/tasks/homeTasks";
import { canSnooze } from "@/lib/tasks/snooze";
import { taskSelection, useSelectedTaskIds } from "@/lib/tasks/taskSelection";
import { plural } from "@/lib/values";
import { SnoozePopover } from "./TaskSnooze";

export function TaskBulkBar({ today }: { today: string }) {
  const ids = useSelectedTaskIds();
  const tasks = useTasks();
  const categories = useTaskCategories();
  const { completeTask, deleteTask, rescheduleTasks } = useAppActions();
  const picked = tasks.filter((t) => ids.has(t.id));
  useEscapeKey(taskSelection.clear, picked.length > 0);
  if (!picked.length) return null;

  const label = plural(picked.length, "task");
  const open = picked.filter((t) => !t.completed);
  const snoozable = picked.filter(canSnooze);
  const setAll = (updates: Partial<Task>, where: string) => {
    rescheduleTasks(picked.map((t) => ({ id: t.id, updates })), `${label} moved to ${where}`);
    taskSelection.clear();
  };

  return (
    <div role="toolbar" aria-label="Selected tasks" className="glass-card sticky top-2 z-20 flex items-center gap-1 flex-wrap rounded-xl px-3 py-2">
      <span className="mr-2 text-xs font-medium">{picked.length} selected</span>
      {open.length > 0 && (
        <Button size="sm" onClick={() => {
            completeTask(open);
            taskSelection.clear();
          }}>
        <Check /> Complete
      </Button>
      )}
      {snoozable.length > 0 && (
        <SnoozePopover tasks={snoozable} today={today} onDone={taskSelection.clear}>
          {({ ref, open: menuOpen, toggle }) => (
            <IconButton icon={AlarmClock} label="Snooze" variant="ghost" ref={ref} onClick={toggle} aria-haspopup="menu" aria-expanded={menuOpen} />
          )}
        </SnoozePopover>
      )}
      <ThemedSelect
        value=""
        placeholder="Category"
        aria-label="Category for the selected tasks"
        options={categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))}
        onChange={(id) => setAll({ categoryId: id }, categories.find((c) => c.id === id)?.name ?? "the category")}
        className="w-32 py-1 text-xs"
      />
      <ThemedSelect
        value=""
        placeholder="Priority"
        aria-label="Priority for the selected tasks"
        options={PRIORITY_OPTIONS}
        onChange={(p) => setAll({ priority: p as Priority }, PRIORITY_OPTIONS.find((o) => o.value === p)?.label ?? p)}
        className="w-28 py-1 text-xs"
      />
      <IconButton
        icon={Trash2}
        label="Delete"
        variant="ghost"
        danger
        onClick={() => {
          deleteTask(picked.map((t) => t.id));
          taskSelection.clear();
        }}
      />
      <IconButton icon={X} label="Clear selection" variant="ghost" className="ml-auto" onClick={taskSelection.clear} />
    </div>
  );
}
