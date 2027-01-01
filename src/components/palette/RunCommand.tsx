import type { Task } from "@/contexts/AppContext";
import type { PaletteCommand } from "@/lib/search/paletteCommand";
import { formatSnoozeDate } from "@/lib/tasks/snooze";
import { toLocalDateStr } from "@/lib/utils";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { AlarmClock, CheckCircle2, DollarSign, Plus, Timer, Zap } from "lucide-react";
import { ITEM, ItemIcon } from "@/components/palette/parts";
import type { ElementType } from "react";

function commandLabel(c: PaletteCommand<Task>): [string, string] {
  if (c.kind === "add") return [`Add task "${c.name}"`, "Today, in your first category"];
  if (c.kind === "log") return [`Log ${c.amount.toFixed(2)} for "${c.name}"`, "An expense, today"];
  if (c.kind === "complete") return [`Complete "${c.task.name}"`, "Mark it done"];
  if (c.kind === "focus") return [`Start focus on "${c.task.name}"`, "Links the Pomodoro to it and starts the timer"];
  if (c.until === "someday") return [`Snooze "${c.task.name}" to Someday`, "Hidden until you unsnooze it"];
  if (c.until) return [`Snooze "${c.task.name}" until ${formatSnoozeDate(c.until, toLocalDateStr())}`, "Hidden until that day"];
  return [`Snooze "${c.task.name}"…`, "Pick a day"];
}

const RUN_ICONS: Record<PaletteCommand<Task>["kind"], ElementType> = { focus: Timer, snooze: AlarmClock, log: DollarSign, add: Plus, complete: CheckCircle2 };

export function RunCommand({ command, onRun }: { command: PaletteCommand<Task>; onRun: () => void }) {
  const [title, hint] = commandLabel(command);
  return (
    <CommandGroup heading="Run">
      <CommandItem value="run-command" onSelect={onRun} className={ITEM}>
        <ItemIcon icon={RUN_ICONS[command.kind]} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">{title}</p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
        <kbd className="rounded-md border px-2 py-0.5 text-[11px] text-muted-foreground font-medium tracking-wider">ENTER</kbd>
      </CommandItem>
    </CommandGroup>
  );
}

export function RecentCommands({ commands, onRun }: { commands: string[]; onRun: (text: string) => void }) {
  return (
    <CommandGroup heading="Recent commands">
      {commands.map((text) => (
        <CommandItem key={text} value={`recent-command-${text}`} onSelect={() => onRun(text)} className={ITEM}>
          <ItemIcon icon={Zap} />
          <p className="flex-1 min-w-0 text-sm font-medium truncate">{text}</p>
          <span className="text-xs text-muted-foreground">run again</span>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
