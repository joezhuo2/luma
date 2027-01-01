import { CommandGroup, CommandItem } from "@/components/ui/command";
import { ArrowRight, CalendarPlus, DollarSign, Plus } from "lucide-react";
import { ITEM, ItemIcon, LineItem, ResultGroup } from "@/components/palette/parts";

export function QuickActions({ tasks, financials, calendar, onAddTask, onLogExpense, onAddEvent }: { tasks: boolean; financials: boolean; calendar: boolean; onAddTask: () => void; onLogExpense: () => void; onAddEvent: () => void }) {
  return (
    <ResultGroup heading="Quick Actions">
      {tasks && <LineItem value="add-new-task" onSelect={onAddTask} icon={Plus} title="Add a new task" hint='or type "add"' />}
      {financials && <LineItem value="log-expense" onSelect={onLogExpense} icon={DollarSign} alt title="Log an expense" hint='or type "log"' />}
      {calendar && <LineItem value="add-new-event" onSelect={onAddEvent} icon={CalendarPlus} title="Add a new event" hint="The Horizon" />}
    </ResultGroup>
  );
}

export function AddTaskCommand({ onSelect }: { onSelect: () => void }) {
  return (
    <CommandGroup heading="Actions">
      <CommandItem
        onSelect={onSelect}
        className={ITEM}
      >
        <ItemIcon icon={Plus} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">Add New Task</p>
          <p className="text-xs text-muted-foreground">Open the task creation form</p>
        </div>
        <ArrowRight className="w-4 h-4 text-muted-foreground/40" />
      </CommandItem>
    </CommandGroup>
  );
}

export function LogExpenseCommand({ onSelect }: { onSelect: () => void }) {
  return (
    <CommandGroup heading="Actions">
      <CommandItem
        onSelect={onSelect}
        className={ITEM}
      >
        <ItemIcon icon={DollarSign} alt />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">Log Transaction</p>
          <p className="text-xs text-muted-foreground">Open the transaction form</p>
        </div>
        <ArrowRight className="w-4 h-4 text-muted-foreground/40" />
      </CommandItem>
    </CommandGroup>
  );
}
