import { useEffect, useState } from "react";
import { Check, Orbit, PenLine } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { useHabitsData } from "@/hooks/useHabits";
import { useOrbitReady, useOrbitTeaser } from "@/hooks/useOrbitReview";
import { useAppActivity } from "@/lib/app/appActivity";
import { dueToday, habitDay, indexChecks, openFirst } from "@/lib/orbit/habits";
import { journalPrompt, useSecondZone, zoneClock } from "@/lib/settings/homeExtras";
import { formatMinutes, kindLabel } from "@/lib/orbit/orbitReview";
import { orbitStore } from "@/lib/orbit/orbitStore";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { HomeCard, type HomeCardProps, homeSize } from "../HomeCard";
import { shortDay } from "./dates";

export function Clock({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const [time, setTime] = useState(new Date());
  const { visible } = useAppActivity();
  useEffect(() => {
    if (!visible) return;
    let timeout: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const now = new Date();
      setTime(now);
      timeout = setTimeout(schedule, 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()));
    };
    schedule();
    return () => clearTimeout(timeout);
  }, [visible]);

  const teaser = useOrbitTeaser(time);
  const { unseen } = useOrbitReady(time);
  const second = zoneClock(time, useSecondZone());
  const { data } = useHabitsData();
  const today = toLocalDateStr(time);
  const habits = data?.habits ?? [];
  const checks = data?.checks ?? [];
  const { due, done } = dueToday(habits, checks, today);
  const index = indexChecks(checks);
  const hour = time.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const openOrbit = () => {
    orbitStore.land(unseen.length > 0 ? null : "current");
    onClick?.();
  };
  const openToday = () => {
    orbitStore.land("today");
    onClick?.();
  };

  return (
    <HomeCard
      space="orbit"
      image="orbit"
      icon={Orbit}
      onOpen={openOrbit}
      actions={
        <>
          {unseen.length > 0 && (
            <GlassTip label={unseen.length > 1 ? "Reviews ready" : `${kindLabel(unseen[0])} review ready`} tone="orbit">
              <span className="h-2 w-2 rounded-full bg-primary" role="img" aria-label="Review ready" />
            </GlassTip>
          )}
          <IconButton icon={PenLine} variant="ghost" label="Daily review" onClick={openToday} />
        </>
      }
    >
      <CardSections
        w={w}
        h={h}
        max={max}
        topPx={120}
        top={
          <>
            <p className="text-xs uppercase tracking-widest text-muted-foreground">{greeting}</p>
            <p className="text-4xl font-bold tracking-tight tabular-nums">{time.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })}</p>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {time.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
              {second && <span className="tabular-nums"> · {second.city} {second.time}</span>}
            </p>
            <p className="mt-1 truncate text-xs tabular-nums">
              {due.length > 0 && `Habits ${done}/${due.length} today · `}
              {teaser ? `This week ${teaser.done} done, ${formatMinutes(teaser.focusMinutes)} focus` : "This week: gathering orbit…"}
            </p>
            <p className="mt-1 truncate text-xs text-muted-foreground" title={journalPrompt(time)}>
              {journalPrompt(time)}
            </p>
          </>
        }
        label="Habits today"
        items={openFirst(due, index, today)}
        row={(habit) => (
          <CardLine
            key={habit.id}
            icon={<span className="h-2 w-2 shrink-0 rounded-full" style={{ background: habit.color }} aria-hidden />}
            end={index.get(habit.id)?.has(today) ? <Check className="h-4 w-4 text-primary" role="img" aria-label="Done" /> : undefined}
          >
            {habit.name}
          </CardLine>
        )}
        extra={
          big &&
          habits.length > 0 && (
            <CardBars
              label="Habits done, last 7 days"
              bars={Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({ label: shortDay(day), value: habitDay(day, habits, index, today).done.length }))}
            />
          )
        }
      />
    </HomeCard>
  );
}
