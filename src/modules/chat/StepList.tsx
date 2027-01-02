import { useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { Bot, Brain, ChevronDown, FilePen, MessageSquareText, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { stepsLabel, type AgentStep } from "./steps";

const EASE = { duration: 0.2, ease: [0.22, 1, 0.36, 1] } as const;
const ICONS = { thought: Brain, said: MessageSquareText, tool: Wrench, change: FilePen };
const ROW = "flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-1 text-left text-xs text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60";
const PRESSABLE = "hover:bg-primary/10 hover:text-foreground active:bg-primary/20";
const LATEST = { live: 5, done: 50 };

function Step({ step: { kind, name, text, sub, failed } }: { step: AgentStep }) {
  const [open, setOpen] = useState(false);
  const Icon = sub ? Bot : ICONS[kind];
  return (
    <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(ROW, PRESSABLE)}>
      <Icon className={cn("mt-0.5 h-3 w-3 shrink-0", failed ? "text-destructive" : "text-primary")} aria-hidden />
      <span className={cn("min-w-0 flex-1", open ? "whitespace-pre-wrap break-words" : "truncate")}>
        {(name || kind === "thought") && <span className="font-medium text-foreground">{name ?? "Thought"} </span>}
        {text}
      </span>
      {failed && <span className="shrink-0 text-destructive">failed</span>}
    </button>
  );
}

/** What the agent thought and did before its answer, folded to one line when it is done. */
export function StepList({ steps, live = false }: { steps: AgentStep[]; live?: boolean }) {
  const [open, setOpen] = useState(live);
  const [all, setAll] = useState(false);
  if (!steps.length) return null;
  const from = all ? 0 : Math.max(0, steps.length - LATEST[live ? "live" : "done"]);
  const single = steps.length === 1;
  return (
    <div aria-live="off" className="text-xs">
      {!single && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(ROW, PRESSABLE, "w-fit max-w-full")}>
          <span className="min-w-0 truncate">{stepsLabel(steps)}</span>
          <ChevronDown className={cn("mt-0.5 h-3 w-3 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      )}
      <AnimatePresence initial={false}>
        {(open || single) && (
          <m.div key="steps" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={EASE} className="overflow-hidden">
            <ul aria-label="What Claude did" className={cn(!single && "ml-3 border-l border-border/50 pl-2")}>
              {from > 0 && (
                <li>
                  <button type="button" onClick={() => setAll(true)} className={cn(ROW, PRESSABLE)}>
                    {from} earlier
                  </button>
                </li>
              )}
              {steps.slice(from).map((step, i) => (
                <li key={from + i}>
                  <Step step={step} />
                </li>
              ))}
            </ul>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
