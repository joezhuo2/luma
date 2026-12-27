import { useEffect, useRef, useState } from "react";
import { Archive, Bell, BellRing, CalendarDays, GripVertical, Plus, Zap } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useHabitActions, useHabitsData } from "@/hooks/useHabits";
import { AutoPicker } from "@/modules/orbit/AutoPicker";
import { autoHabits, autoHint, useAutoHabits } from "@/lib/autoHabits";
import { ColorPicker } from "@/components/ui/color-picker";
import { NumberInput } from "@/components/ui/number-input";
import { HABIT_COLORS, HABIT_NAME_MAX, HABIT_UNIT_MAX, type Habit } from "@/lib/habits";
import { MAX_HABIT_REMINDERS_PER_DAY, habitReminders, useHabitReminders } from "@/lib/habitReminders";

const WEEKDAY_BUTTONS = [
  { day: 1, label: "Mo" },
  { day: 2, label: "Tu" },
  { day: 3, label: "We" },
  { day: 4, label: "Th" },
  { day: 5, label: "Fr" },
  { day: 6, label: "Sa" },
  { day: 0, label: "Su" },
];

const scheduleHint = (habit: Habit) =>
  habit.weeklyTarget
    ? `${habit.weeklyTarget} times a week`
    : habit.weekdays?.length
      ? WEEKDAY_BUTTONS.filter((b) => habit.weekdays?.includes(b.day)).map((b) => b.label).join(" ")
      : "Every day";

/** Every day, chosen weekdays, or a number of times a week. */
function SchedulePicker({ habit }: { habit: Habit }) {
  const { updateHabit } = useHabitActions();
  const mode = habit.weeklyTarget ? "weekly" : habit.weekdays?.length ? "days" : "daily";
  const set = (changes: { weekdays?: number[] | null; weeklyTarget?: number | null }) => void updateHabit(habit.id, changes);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Schedule for ${habit.name}`}>
        {(
          [
            ["daily", "Every day", { weekdays: null, weeklyTarget: null }],
            ["days", "Chosen days", { weekdays: [1, 2, 3, 4, 5], weeklyTarget: null }],
            ["weekly", "Times a week", { weekdays: null, weeklyTarget: 3 }],
          ] as const
        ).map(([id, label, changes]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            className={`orbit-chip ${mode === id ? "orbit-chip-on" : ""}`}
            onClick={() => mode !== id && set({ ...changes, weekdays: changes.weekdays && [...changes.weekdays] })}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "days" && (
        <div className="flex gap-1" role="group" aria-label={`Days for ${habit.name}`}>
          {WEEKDAY_BUTTONS.map(({ day, label }) => {
            const on = !!habit.weekdays?.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                className={`orbit-chip px-2 ${on ? "orbit-chip-on" : ""}`}
                onClick={() => {
                  const next = on ? (habit.weekdays ?? []).filter((d) => d !== day) : [...(habit.weekdays ?? []), day];
                  set({ weekdays: next.length ? next : null });
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      {mode === "weekly" && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <NumberInput
            unstyled
            min={1}
            max={7}
            value={habit.weeklyTarget ?? 3}
            onChange={(e) => set({ weeklyTarget: Math.max(1, Math.min(7, Math.round(Number(e.target.value)) || 1)) })}
            aria-label={`Times a week for ${habit.name}`}
            className="orbit-textarea py-1.5 text-xs w-16 text-right"
          />
          times a week, on any days
        </label>
      )}
      <p className="text-[11px] text-muted-foreground">Days off do not break the streak.</p>
      <AmountPicker habit={habit} />
    </div>
  );
}

/** A daily amount to reach (8 glasses, 30 min); empty for a plain tick. */
function AmountPicker({ habit }: { habit: Habit }) {
  const { updateHabit } = useHabitActions();
  const [unit, setUnit] = useState(habit.unit ?? "");
  useEffect(() => setUnit(habit.unit ?? ""), [habit.unit]);
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <NumberInput
        unstyled
        min={0}
        max={9999}
        placeholder="1"
        value={habit.target ?? ""}
        onChange={(e) => {
          const target = Math.min(9999, Math.round(Number(e.target.value)) || 0);
          void updateHabit(habit.id, { target: target > 0 ? target : null });
        }}
        aria-label={`Daily amount for ${habit.name}`}
        className="orbit-textarea py-1.5 text-xs w-16 text-right"
      />
      <input
        value={unit}
        onChange={(e) => setUnit(e.target.value)}
        onBlur={() => unit.trim() !== (habit.unit ?? "") && void updateHabit(habit.id, { unit: unit.trim() || null })}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        maxLength={HABIT_UNIT_MAX}
        placeholder="unit"
        aria-label={`Unit for ${habit.name}`}
        className="orbit-textarea py-1.5 text-xs w-24"
      />
      a day (empty: a plain tick)
    </div>
  );
}

/** A reminder time for one habit and how many hourly reminders a day it gets. */
function ReminderPicker({ habit }: { habit: Habit }) {
  const reminder = useHabitReminders()[habit.id];
  const [perDay, setPerDay] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <input
          type="time"
          value={reminder?.time ?? ""}
          onChange={(e) => habitReminders.setTime(habit.id, e.target.value || null)}
          aria-label={`Reminder time for ${habit.name}`}
          className="orbit-textarea py-1.5 text-xs w-32"
        />
        {reminder && (
          <button type="button" className="orbit-button-ghost text-xs" onClick={() => habitReminders.setTime(habit.id, null)}>
            No reminder
          </button>
        )}
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <NumberInput
          unstyled
          min={0}
          max={MAX_HABIT_REMINDERS_PER_DAY}
          disabled={!reminder}
          value={perDay ?? reminder?.perDay ?? 1}
          onChange={(e) => setPerDay(e.target.value)}
          onBlur={() => {
            if (perDay !== null) habitReminders.setPerDay(habit.id, perDay);
            setPerDay(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          aria-label={`Reminders a day for ${habit.name}`}
          className="orbit-textarea py-1.5 text-xs w-16 text-right"
        />
        times a day, an hour apart, until ticked (0 = no limit)
      </label>
    </div>
  );
}

function HabitRow({
  habit,
  dragging,
  onGrab,
  onMove,
  onArchive,
}: {
  habit: Habit;
  dragging: boolean;
  onGrab: (e: React.PointerEvent) => void;
  onMove: (delta: -1 | 1) => void;
  onArchive: () => void;
}) {
  const { updateHabit } = useHabitActions();
  const [name, setName] = useState(habit.name);
  const [picking, setPicking] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [automating, setAutomating] = useState(false);
  const rule = useAutoHabits().rules[habit.id];
  const reminder = useHabitReminders()[habit.id];
  useEffect(() => setName(habit.name), [habit.name]);

  const commitName = () => {
    if (name.trim() && name.trim() !== habit.name) void updateHabit(habit.id, { name });
    else setName(habit.name);
  };

  return (
    <li className={`orbit-habit-row ${dragging ? "orbit-habit-row-dragging" : ""}`} data-habit-id={habit.id}>
      <div className="flex items-center gap-2">
        <GlassTip label="Drag to reorder" hint="Or use the arrow keys" tone="orbit">
          <button
            type="button"
            className="orbit-habit-grip"
            aria-label={`Move ${habit.name}`}
            onPointerDown={onGrab}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                onMove(e.key === "ArrowUp" ? -1 : 1);
              }
            }}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>
        </GlassTip>
        <GlassTip label="Colour" hint={picking ? "Close" : "Change"} tone="orbit">
          <button
            type="button"
            className="orbit-habit-dot orbit-habit-dot-button"
            style={{ background: habit.color }}
            aria-label={`Colour of ${habit.name}`}
            aria-expanded={picking}
            onClick={() => setPicking((p) => !p)}
          />
        </GlassTip>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              setName(habit.name);
            }
          }}
          maxLength={HABIT_NAME_MAX}
          aria-label="Habit name"
          className="orbit-habit-name"
        />
        <GlassTip label="Schedule and amount" hint={scheduleHint(habit)} tone="orbit">
          <button
            type="button"
            className="orbit-icon-button"
            aria-label={`Schedule for ${habit.name}`}
            aria-expanded={scheduling}
            onClick={() => setScheduling((s) => !s)}
          >
            <CalendarDays className="w-3.5 h-3.5" />
          </button>
        </GlassTip>
        <GlassTip label="Reminder" hint={reminder ? `At ${reminder.time}` : "Off"} tone="orbit">
          <button
            type="button"
            className="orbit-icon-button"
            aria-label={`Reminder for ${habit.name}`}
            aria-expanded={reminding}
            onClick={() => setReminding((r) => !r)}
          >
            {reminder ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
          </button>
        </GlassTip>
        <GlassTip label="Ticks itself" hint={autoHint(rule)} tone="orbit">
          <button
            type="button"
            className="orbit-icon-button"
            aria-label={`Ticks itself: ${habit.name}`}
            aria-expanded={automating}
            onClick={() => setAutomating((a) => !a)}
          >
            <Zap className={`w-3.5 h-3.5 ${rule ? "fill-current" : ""}`} />
          </button>
        </GlassTip>
        <GlassTip label="Remove" hint="Its history stays in past reviews" tone="orbit">
          <button type="button" className="orbit-icon-button orbit-habit-archive" onClick={onArchive} aria-label={`Remove ${habit.name}`}>
            <Archive className="w-3.5 h-3.5" />
          </button>
        </GlassTip>
      </div>
      {picking && (
        <div className="mt-2.5 pl-7">
          <ColorPicker value={habit.color} onChange={(color) => void updateHabit(habit.id, { color })} label={`Colour of ${habit.name}`} />
        </div>
      )}
      {scheduling && (
        <div className="mt-2.5 pl-7">
          <SchedulePicker habit={habit} />
        </div>
      )}
      {reminding && (
        <div className="mt-2.5 pl-7">
          <ReminderPicker habit={habit} />
        </div>
      )}
      {automating && (
        <div className="mt-2.5 pl-7">
          <AutoPicker habit={habit} />
        </div>
      )}
    </li>
  );
}

/**
 * Add, rename, recolour, reorder, set reminders and self-ticking for, and remove habits. Removing archives: the
 * habit leaves the Today card, and its check-offs still count in reviews of
 * the periods it was active in.
 */
export function HabitManager({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data } = useHabitsData();
  const { addHabit, archiveHabit, reorderHabits } = useHabitActions();
  const active = (data?.habits ?? []).filter((h) => !h.archivedAt);

  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(HABIT_COLORS[0]);
  const [adding, setAdding] = useState(false);
  const [archiving, setArchiving] = useState<Habit | null>(null);

  // While dragging, the order lives here; it is saved on release.
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const ids = order ?? active.map((h) => h.id);
  const byId = new Map(active.map((h) => [h.id, h]));
  const rows = ids.map((id) => byId.get(id)).filter((h): h is Habit => !!h);

  const grab = (id: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = active.map((h) => h.id);
    let current = start;
    setOrder(start);
    setDragId(id);
    document.body.classList.add("home-dragging");

    const move = (ev: PointerEvent) => {
      const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-habit-id]") ?? []);
      const others = items.filter((el) => el.dataset.habitId !== id);
      // The slot is how many of the other rows sit above the pointer.
      const slot = others.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2 < ev.clientY;
      }).length;
      const rest = current.filter((x) => x !== id);
      const next = [...rest.slice(0, slot), id, ...rest.slice(slot)];
      if (next.join() !== current.join()) {
        current = next;
        setOrder(next);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.classList.remove("home-dragging");
      setDragId(null);
      void reorderHabits(current).finally(() => setOrder(null));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const nudge = (id: string, delta: -1 | 1) => {
    const list = active.map((h) => h.id);
    const i = list.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    void reorderHabits(list);
  };

  const add = async () => {
    if (!name.trim() || adding) return;
    setAdding(true);
    const added = await addHabit(name, color);
    setAdding(false);
    if (added) setName("");
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="orbit-dialog max-w-md max-h-[85vh] overflow-y-auto scrollbar-thin">
          <DialogHeader>
            <DialogTitle className="text-foreground text-lg">Habits</DialogTitle>
            <DialogDescription className="text-xs">
              Tick them off in the Today card. Removing a habit keeps its history in past reviews.
            </DialogDescription>
          </DialogHeader>

          {rows.length ? (
            <ol ref={listRef} className="grid gap-1.5" aria-label="Your habits">
              {rows.map((h) => (
                <HabitRow
                  key={h.id}
                  habit={h}
                  dragging={dragId === h.id}
                  onGrab={grab(h.id)}
                  onMove={(d) => nudge(h.id, d)}
                  onArchive={() => setArchiving(h)}
                />
              ))}
            </ol>
          ) : (
            <p className="orbit-empty text-center py-3">No habits yet</p>
          )}

          <form
            className="grid gap-3 border-t border-[hsl(var(--orbit-ice)/0.12)] pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <p className="orbit-card-title">Add a habit</p>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={HABIT_NAME_MAX}
              placeholder="Read 20 pages"
              aria-label="New habit name"
              className="orbit-textarea"
            />
            <ColorPicker value={color} onChange={setColor} label="New habit colour" />
            <button type="submit" className="orbit-button" disabled={!name.trim() || adding}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add habit
            </button>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!archiving} onOpenChange={(o) => !o && setArchiving(null)}>
        <AlertDialogContent className="orbit-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove “{archiving?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              It leaves the Today card from today on. Its check-offs stay, and still count in reviews of the weeks and months it was
              tracked in.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="orbit-button-ghost">Keep it</AlertDialogCancel>
            <AlertDialogAction
              className="orbit-button orbit-button-danger"
              onClick={() => {
                if (archiving) {
                  autoHabits.setRule(archiving.id, null);
                  void archiveHabit(archiving.id);
                }
                setArchiving(null);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
