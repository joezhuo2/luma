import { useMemo, useState } from "react";
import { type Task } from "@/contexts/AppContext";
import { m, AnimatePresence } from "framer-motion";
import { ChevronDown, AlarmClock } from "lucide-react";
import { snoozedSections } from "@/lib/tasks/snooze";
import { EXPAND_TRANSITION, type NestHandlers, TaskItem } from "./TaskItem";

/**
 * A "Show 3 completed" button over a list that stays folded away until it is
 * pressed. Opens and closes on the same ease as a card's details.
 */
export function CollapsedGroup({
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

/**
 * The collapsed "Snoozed (n)" section under the List and Board: dated snoozes
 * soonest first, then Someday. Opens and closes on the card's expand ease.
 */
export function SnoozedSection({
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
