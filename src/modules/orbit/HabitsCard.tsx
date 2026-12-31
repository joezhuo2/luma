import { useState } from "react";
import { Check, Repeat, Settings2 } from "lucide-react";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { useColumns } from "@/components/cards/useColumns";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useHabitActions, useHabitsData } from "@/hooks/useHabits";
import { useToday } from "@/hooks/useToday";
import { dueToday, indexChecks, isActiveOn, openFirst } from "@/lib/habits";
import { COLS } from "@/lib/cardLayout";
import { orbitStore } from "@/lib/orbitStore";
import { itemsOf } from "@/modules/orbit/bits";
import { HabitManager } from "@/modules/orbit/HabitManager";
import { HabitsToday } from "@/modules/orbit/HabitsToday";
import { OrbitFrame, useOrbitPage } from "@/modules/orbit/view";

const landOnToday = () => orbitStore.land("today");

export function HabitsCard({ w, h, settings }: CardProps) {
  const page = useOrbitPage();
  const squeezed = useColumns() < COLS;
  const today = useToday();
  const [managing, setManaging] = useState(false);
  const { data, error, isLoading } = useHabitsData();
  const { setToday, setAmount } = useHabitActions();
  const checks = data?.checks ?? [];
  const index = indexChecks(checks);
  const { due, done } = dueToday(data?.habits ?? [], checks, today);
  const period = page?.habitGrid ?? (settings.period as "weekly" | "monthly");
  const full = (squeezed && itemsOf(settings) >= due.length) || h > 1 || w === 3 || !data?.habits.some((habit) => isActiveOn(habit, today));

  return (
    <OrbitFrame
      icon={Repeat}
      fixed
      land={landOnToday}
      loading={isLoading}
      actions={
        <>
          {full && due.length > 0 && (
            <span className="orbit-habits-count">
              {done}/{due.length} today
            </span>
          )}
          {!error && (
            <GlassTip label="Manage habits" hint="Add, rename, recolour or reorder" tone="orbit">
              <button type="button" className="orbit-icon-button" onClick={() => setManaging(true)} aria-label="Manage habits">
                <Settings2 className="w-3.5 h-3.5" />
              </button>
            </GlassTip>
          )}
        </>
      }
    >
      {full ? (
        <HabitsToday kind={h > 1 ? period : "weekly"} today={today} stacked={w === 1} />
      ) : (
        <CardSections
          w={w}
          h={h}
          max={itemsOf(settings)}
          top={
            <p className="flex items-baseline gap-2">
              <AnimatedNumber className="text-3xl font-bold" value={done} />
              <span className="truncate text-sm text-muted-foreground">of {due.length} done today</span>
            </p>
          }
          label="Habits today"
          items={openFirst(due, index, today)}
          empty="Nothing to tick today."
          row={(habit) => {
            const ticked = !!index.get(habit.id)?.has(today);
            const amount = checks.find((c) => c.habitId === habit.id && c.day === today)?.amount ?? 0;
            return (
              <CardLine
                key={habit.id}
                pressed={ticked}
                onClick={() => void (habit.target ? setAmount(habit.id, ticked ? 0 : habit.target) : setToday(habit.id, !ticked))}
                icon={
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2" style={{ borderColor: habit.color }} aria-hidden>
                    {ticked && <Check className="h-2.5 w-2.5" style={{ color: habit.color }} />}
                  </span>
                }
                end={habit.target ? `${+amount.toFixed(2)}/${habit.target}${habit.unit ? ` ${habit.unit}` : ""}` : undefined}
              >
                {habit.name}
              </CardLine>
            );
          }}
        />
      )}
      <HabitManager open={managing} onOpenChange={setManaging} />
    </OrbitFrame>
  );
}

export default HabitsCard;
