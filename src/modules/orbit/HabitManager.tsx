import { useEffect, useRef, useState } from "react";
import { Archive, Bell, BellRing, CalendarDays, GripVertical, Plus, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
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
import { autoHabits, autoHint, useAutoHabits } from "@/lib/orbit/autoHabits";
import { ColorPicker } from "@/components/ui/color-picker";
import { HABIT_NAME_MAX, type Habit } from "@/lib/orbit/habits";
import { useHabitReminders } from "@/lib/orbit/habitReminders";
import { currentPalette } from "@/lib/settings/look";
import { ReminderPicker, SchedulePicker, scheduleHint } from "./HabitPickers";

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
        <IconButton
          icon={GripVertical}
          label={`Move ${habit.name}`}
          hint="Drag to reorder, or use the arrow keys"
          tone="orbit"
          variant="ghost"
          small
          className="orbit-habit-grip"
          onPointerDown={onGrab}
          onKeyDown={(e) => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                onMove(e.key === "ArrowUp" ? -1 : 1);
              }
            }}
        />
        <GlassTip label={`Colour of ${habit.name}`} hint={picking ? "Close" : "Change"} tone="orbit">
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
        <IconButton
          icon={CalendarDays}
          label={`Schedule for ${habit.name}`}
          hint={scheduleHint(habit)}
          tone="orbit"
          variant="ghost"
          small
          aria-expanded={scheduling}
          onClick={() => setScheduling((s) => !s)}
        />
        <IconButton
          icon={reminder ? BellRing : Bell}
          label={`Reminder for ${habit.name}`}
          hint={reminder ? `At ${reminder.time}` : "Off"}
          tone="orbit"
          variant="ghost"
          small
          aria-expanded={reminding}
          onClick={() => setReminding((r) => !r)}
        />
        <IconButton
          icon={Zap}
          label={`Ticks itself: ${habit.name}`}
          hint={autoHint(rule)}
          tone="orbit"
          variant="ghost"
          small
          className={rule ? "[&_svg]:fill-current" : undefined}
          aria-expanded={automating}
          onClick={() => setAutomating((a) => !a)}
        />
        <IconButton icon={Archive} label={`Remove ${habit.name}`} hint="Its history stays in past reviews" tone="orbit" variant="ghost" small danger onClick={onArchive} />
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
  const [color, setColor] = useState(() => currentPalette()[0]);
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
            <Button type="submit" size="sm" disabled={!name.trim() || adding}>
              <Plus aria-hidden="true" />
              Add habit
            </Button>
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
