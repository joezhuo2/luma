import { useMemo } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { m, AnimatePresence, type Variants } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toLocalDateStr } from "@/lib/utils";
import { type CalendarEvent } from "@/hooks/useGoogleCalendar";
import { type Task } from "@/contexts/AppContext";
import { dotsForDate } from "@/lib/calendar/horizonDots";

/** Tooltip border stops matching the Horizon's accretion-disk blues. */
export const HORIZON_TIP: [string, string] = ["#93c5fd", "#2563eb"];

/**
 * Paging between months: the old month fades out toward the side you left
 * and the new one fades in from the other, dots included. Framer Motion runs
 * it in JS, so it plays in performance mode too.
 */
const monthSlide: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 24 }),
  center: { opacity: 1, x: 0, transition: { duration: 0.2, ease: "easeOut" } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -24, transition: { duration: 0.15, ease: "easeIn" } }),
};

/** Milliseconds between one cell's dots and the next in the opening cascade. */
const CASCADE_STEP_MS = 14;

export function MonthGrid({
  currentDate,
  direction,
  cascade,
  events,
  tasks,
  color,
  onPrev,
  onNext,
  onSelectDay,
}: {
  currentDate: Date;
  /** 1 after paging forward, -1 after paging back. */
  direction: number;
  /** Pop the dots in cell by cell (the page's first load) instead of fading them. */
  cascade: boolean;
  events: CalendarEvent[];
  tasks: Task[];
  color: string;
  onPrev: () => void;
  onNext: () => void;
  onSelectDay: (dateStr: string) => void;
}) {
  const monthKey = `${currentDate.getFullYear()}-${currentDate.getMonth()}`;

  return (
    <div className="glass-card p-6">
      <div className="flex items-center justify-between mb-6">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <m.h2
            key={monthKey}
            custom={direction}
            variants={monthSlide}
            initial="enter"
            animate="center"
            exit="exit"
            className="text-lg font-semibold"
          >
            {currentDate.toLocaleDateString("en-US", {
              month: "long",
              year: "numeric",
            })}
          </m.h2>
        </AnimatePresence>
        <div className="flex gap-1">
          <IconButton icon={ChevronLeft} label="Previous month" variant="ghost" onClick={onPrev} />
          <IconButton icon={ChevronRight} label="Next month" variant="ghost" onClick={onNext} />
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-2">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <p key={d} className="text-[11px] text-muted-foreground text-center py-1">
            {d}
          </p>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false} custom={direction}>
        <m.div
          key={monthKey}
          custom={direction}
          variants={monthSlide}
          initial="enter"
          animate="center"
          exit="exit"
        >
          <MonthDays
            currentDate={currentDate}
            events={events}
            tasks={tasks}
            color={color}
            cascade={cascade}
            onSelectDay={onSelectDay}
          />
        </m.div>
      </AnimatePresence>
    </div>
  );
}

function MonthDays({
  currentDate,
  events,
  tasks,
  color,
  cascade,
  onSelectDay,
}: {
  currentDate: Date;
  events: CalendarEvent[];
  tasks: Task[];
  color: string;
  cascade: boolean;
  onSelectDay: (dateStr: string) => void;
}) {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = toLocalDateStr();

  const days = useMemo(() => {
    const arr: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) arr.push(null);
    for (let i = 1; i <= daysInMonth; i++) arr.push(i);
    return arr;
  }, [firstDay, daysInMonth]);

  const getDateStr = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const dotsByDay = useMemo(
    () => days.map((day) => (day === null ? [] : dotsForDate(getDateStr(day), events, tasks, color))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days, year, month, events, tasks, color],
  );

  return (
    <div className="grid grid-cols-7 gap-1">
      {days.map((day, i) => {
        if (day === null) return <div key={`empty-${i}`} />;
        const dateStr = getDateStr(day);
        const dots = dotsByDay[i];
        const count = dots.length;
        const isToday = dateStr === today;

        return (
          <button
            key={day}
            onClick={() => onSelectDay(dateStr)}
            className={`relative aspect-square flex flex-col items-center justify-center rounded-lg text-sm transition-colors hover:bg-secondary/50 ${
              isToday ? "ring-1 ring-primary bg-primary/10 font-semibold" : ""
            }`}
            style={
              count > 3
                ? {
                    boxShadow: `0 0 12px hsl(var(--primary) / ${Math.min(count * 0.1, 0.5)})`,
                  }
                : undefined
            }
          >
            {day}
            {count > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5 mt-1 max-w-[64px]">
                {dots.slice(0, 15).map((dot, j) => (
                  <div
                    key={dot.key}
                    // The fade is marked data-smooth so it survives performance
                    // mode; the cascade is switched off there (src/styles/horizon-dots.css).
                    data-smooth={cascade ? undefined : ""}
                    className={`horizon-dot w-2 h-2 rounded-full ${
                      cascade ? "horizon-dot-cascade" : "horizon-dot-fade"
                    }`}
                    style={
                      {
                        background: dot.color,
                        boxShadow: `0 0 4px ${dot.color}`,
                        "--dot-delay": `${i * CASCADE_STEP_MS + j * 20}ms`,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
