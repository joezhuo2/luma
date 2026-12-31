import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import type { CardDef } from "@/components/cards/card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Check, Repeat } from "lucide-react";
import { useHabitActions, useHabitsData } from "@/hooks/useHabits";
import { useToday } from "@/hooks/useToday";
import { dueToday, indexChecks, isActiveOn, openFirst } from "@/lib/habits";
import { HabitsToday } from "./HabitsToday";

function HabitsCard({ w, h, period }: { w: number; h: number; period: "weekly" | "monthly" }) {
  const today = useToday();
  const { data } = useHabitsData();
  const { setToday, setAmount } = useHabitActions();
  const checks = data?.checks ?? [];
  const index = indexChecks(checks);
  const { due, done } = dueToday(data?.habits ?? [], checks, today);

  return (
    <CardFrame icon={Repeat}>
      {h > 1 || !data?.habits.some((habit) => isActiveOn(habit, today)) ? (
        <HabitsToday kind={period} today={today} titled={false} />
      ) : (
        <CardSections
          w={w}
          h={h}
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
    </CardFrame>
  );
}

export const HABITS_CARD: CardDef = {
  id: "habits",
  label: "Habits",
  defaultSize: { w: 1, h: 2 },
  pinnable: true,
  settings: [
    {
      key: "period",
      type: "choice",
      label: "Period",
      when: ({ h }) => h > 1,
      options: [
        { id: "weekly", label: "Week" },
        { id: "monthly", label: "Month" },
      ],
      default: "weekly",
    },
  ],
  render: ({ w, h, settings }) => <HabitsCard w={w} h={h} period={settings.period as "weekly" | "monthly"} />,
};

export default [HABITS_CARD] satisfies CardDef[];
