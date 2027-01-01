import { type Task, useTaskCategories } from "@/contexts/AppContext";
import { nestTargets } from "@/lib/tasks/subtasks";
import { canSnooze, formatSnoozeDate, ownSnoozed, snoozePresets } from "@/lib/tasks/snooze";
import { toLocalDateStr } from "@/lib/utils";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { AlarmClock, ArrowRight, CheckCircle2, CornerLeftUp, Infinity as InfinityIcon, ListTree, Sunrise, X } from "lucide-react";
import { ITEM, ItemIcon, ResultGroup } from "@/components/palette/parts";

export function NestPicker({ child, tasks, onPick, onCancel }: { child: Task; tasks: Task[]; onPick: (parent: Task) => void; onCancel: () => void }) {
  return (
    <CommandGroup heading={`Subtask of… (${child.name})`}>
      {nestTargets(child.id, tasks).map((parent) => (
        <CommandItem
          key={parent.id}
          value={`parent-${parent.id}-${parent.name}`}
          onSelect={() => onPick(parent)}
          className={ITEM}
        >
          <ItemIcon icon={ListTree} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{parent.name}</p>
            <p className="text-xs text-muted-foreground">{parent.startDate}</p>
          </div>
        </CommandItem>
      ))}
      <CommandItem
        value="parent-cancel"
        onSelect={onCancel}
        className={ITEM}
      >
        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-white/5">
          <X className="w-4 h-4 text-muted-foreground" />
        </div>
        <p className="text-sm font-medium">Cancel</p>
      </CommandItem>
    </CommandGroup>
  );
}

export function SnoozePicker({ task, onPick, onCancel }: { task: Task; onPick: (until: string | "someday") => void; onCancel: () => void }) {
  return (
    <CommandGroup heading={`Snooze until… (${task.name})`}>
      {snoozePresets(toLocalDateStr()).map((preset) => (
        <CommandItem
          key={preset.id}
          value={`snooze-${preset.id}-${preset.label}`}
          onSelect={() => onPick(preset.date)}
          className={ITEM}
        >
          <ItemIcon icon={AlarmClock} />
          <p className="flex-1 min-w-0 text-sm font-medium truncate">{preset.label}</p>
          <span className="text-xs text-muted-foreground">{formatSnoozeDate(preset.date, toLocalDateStr())}</span>
        </CommandItem>
      ))}
      <CommandItem
        value="snooze-someday-Someday"
        onSelect={() => onPick("someday")}
        className={ITEM}
      >
        <ItemIcon icon={InfinityIcon} />
        <p className="flex-1 min-w-0 text-sm font-medium truncate">Someday</p>
        <span className="text-xs text-muted-foreground">No date</span>
      </CommandItem>
      <CommandItem
        value="snooze-cancel"
        onSelect={onCancel}
        className={ITEM}
      >
        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-white/5">
          <X className="w-4 h-4 text-muted-foreground" />
        </div>
        <p className="text-sm font-medium">Cancel</p>
      </CommandItem>
    </CommandGroup>
  );
}

interface TaskResultsProps {
  matches: Task[];
  tasks: Task[];
  onOpen: (task: Task) => void;
  onNest: (task: Task) => void;
  onUnnest: (task: Task) => void;
  onSnooze: (task: Task) => void;
  onUnsnooze: (task: Task) => void;
}

export function TaskResults({ matches, tasks, onOpen, onNest, onUnnest, onSnooze, onUnsnooze }: TaskResultsProps) {
  const taskCategories = useTaskCategories();
  const best = matches[0];
  return (
    <>
      <ResultGroup heading="Tasks">
        {matches.slice(0, 5).map((task) => {
          const cat = taskCategories.find((c) => c.id === task.categoryId);
          return (
            <CommandItem
              key={task.id}
              value={`task-${task.name}-${cat?.name ?? ""}`}
              onSelect={() => onOpen(task)}
              className={ITEM}
            >
              <div className="search-overlay-icon flex items-center justify-center w-8 h-8 rounded-lg">
                <CheckCircle2
                  className={`w-4 h-4 ${task.completed ? "opacity-60" : ""}`}
                />
              </div>
              <div className="flex-1 min-w-0">
                <p
                  className={`text-sm font-medium truncate ${task.completed ? "line-through text-muted-foreground" : ""}`}
                >
                  {task.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {cat?.name ?? "Uncategorized"} · {task.startDate}
                </p>
              </div>
            </CommandItem>
          );
        })}
      </ResultGroup>
      {/* Nest or un-nest the best match: one action per row would crowd the list. */}
      {!best.completed && (
        <CommandGroup heading="Task actions">
          {best.parentId ? (
            <CommandItem
              value={`unnest-${best.name}`}
              onSelect={() => onUnnest(best)}
              className={ITEM}
            >
              <ItemIcon icon={CornerLeftUp} />
              <p className="flex-1 min-w-0 text-sm font-medium truncate">Move "{best.name}" to top level</p>
            </CommandItem>
          ) : (
            nestTargets(best.id, tasks).length > 0 && (
              <CommandItem
                value={`nest-${best.name}`}
                onSelect={() => onNest(best)}
                className={ITEM}
              >
                <ItemIcon icon={ListTree} />
                <p className="flex-1 min-w-0 text-sm font-medium truncate">Make "{best.name}" a subtask of…</p>
                <ArrowRight className="w-4 h-4 text-muted-foreground/40" />
              </CommandItem>
            )
          )}
          {/* Snooze or wake the best match. Children follow their parent. */}
          {canSnooze(best) &&
            (ownSnoozed(best, toLocalDateStr()) ? (
              <CommandItem
                value={`unsnooze-${best.name}`}
                onSelect={() => onUnsnooze(best)}
                className={ITEM}
              >
                <ItemIcon icon={Sunrise} />
                <p className="flex-1 min-w-0 text-sm font-medium truncate">Unsnooze "{best.name}"</p>
              </CommandItem>
            ) : (
              <CommandItem
                value={`snooze-task-${best.name}`}
                onSelect={() => onSnooze(best)}
                className={ITEM}
              >
                <ItemIcon icon={AlarmClock} />
                <p className="flex-1 min-w-0 text-sm font-medium truncate">Snooze "{best.name}"…</p>
                <ArrowRight className="w-4 h-4 text-muted-foreground/40" />
              </CommandItem>
            ))}
        </CommandGroup>
      )}
    </>
  );
}
