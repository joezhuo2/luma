import { Button } from "@/components/ui/button";
import { useMemo, useState, useRef } from "react";
import { useAppActions, useTaskCategories, useTasks, type Task, type Priority } from "@/contexts/AppContext";
import { X } from "lucide-react";
import { cleanRepeat, ordinal, toLocalDateStr, WEEKDAY_SHORT, type RepeatKind, type RepeatRule } from "@/lib/utils";
import { IconButton } from "@/components/ui/icon-button";
import { DateField, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { DialogTitle } from "@/components/ui/dialog";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { NumberInput } from "@/components/ui/number-input";
import { withStartTime } from "@/lib/tasks/autoEndTime";
import { MAX_NOTES, nestTargets, type ChecklistItem } from "@/lib/tasks/subtasks";
import { NotePicker } from "./TaskNoteLink";
import { TopicLinkControl } from "@/modules/observatory/TopicLinkControl";
import { ChecklistEditor } from "./TaskSubtasks";
import { useChanged } from "@/hooks/useChanged";
import { useDraft } from "@/hooks/useDraft";
import { taskItem } from "@/lib/items/itemSources";
import { RelatedList } from "@/components/links/Related";
import { leaveWhen, useFormLeave, useOpened } from "@/lib/items/openItem";
import { EstimatePicker } from "./TaskQuickEdit";

type RepeatChoice = "none" | RepeatKind;

const repeatOptions: { value: RepeatChoice; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "days", label: "Every N days" },
  { value: "weekly", label: "Weekly on…" },
  { value: "monthly", label: "Monthly" },
  { value: "after", label: "N days after done" },
];

const weekdayOf = (dateStr: string) => new Date(`${dateStr}T12:00:00`).getDay();

/** Repeat editor state. Every field is kept, so switching kinds doesn't lose what was typed. */
function initialRepeat(rule: RepeatRule | undefined, startDate: string) {
  return {
    kind: (rule?.kind ?? "none") as RepeatChoice,
    every: rule && "every" in rule ? rule.every : 1,
    weekdays: rule?.kind === "weekly" ? rule.weekdays : [weekdayOf(startDate)],
  };
}

function buildRepeat(r: ReturnType<typeof initialRepeat>): RepeatRule | undefined {
  switch (r.kind) {
    case "none":
      return undefined;
    case "days":
    case "after":
      return cleanRepeat({ kind: r.kind, every: r.every });
    case "weekly":
      return cleanRepeat({ kind: "weekly", weekdays: r.weekdays });
    case "monthly":
      return { kind: "monthly" };
  }
}

/** "Subtask of" picker value for no parent. */
const NO_PARENT = "__none__";

export function TaskForm({ onClose, editingTask }: { onClose: () => void; editingTask?: Task | null }) {
  const { addTask, updateTask, rescheduleTasks } = useAppActions();
  const taskCategories = useTaskCategories();
  const tasks = useTasks();
  const today = toLocalDateStr();
  const { draft, saved: linkSent } = useDraft("task");
  const [repeat, setRepeat] = useState(() => initialRepeat(editingTask?.repeat, editingTask?.startDate || draft?.startDate || today));
  const [form, setForm] = useState({
    name: editingTask?.name || draft?.name || "",
    startDate: editingTask?.startDate || draft?.startDate || today,
    startTime: editingTask?.startTime || draft?.startTime || "09:00",
    endDate: editingTask?.endDate || draft?.endDate || today,
    endTime: editingTask?.endTime || draft?.endTime || "10:00",
    priority: (editingTask?.priority || "medium") as Priority,
    categoryId: editingTask?.categoryId || taskCategories[0]?.id || "",
  });
  const [estimate, setEstimate] = useState<number | undefined>(editingTask?.estimateMinutes);
  const [notes, setNotes] = useState(editingTask?.notes ?? draft?.notes ?? "");
  const [notePath, setNotePath] = useState(editingTask?.notePath);
  const [checklist, setChecklist] = useState<ChecklistItem[]>(editingTask?.checklist ?? []);
  const [parentId, setParentId] = useState(editingTask?.parentId ?? NO_PARENT);
  // A task with children of its own cannot be nested (one level deep).
  const hasChildren = !!editingTask && tasks.some((t) => t.parentId === editingTask.id);
  const parentOptions = useMemo(() => {
    const targets = nestTargets(editingTask?.id, tasks);
    // Keep the current parent listed even if it is now completed.
    const current = tasks.find((t) => t.id === editingTask?.parentId);
    if (current && !targets.includes(current)) targets.unshift(current);
    return [{ value: NO_PARENT, label: "None (top level)" }, ...targets.map((t) => ({ value: t.id, label: t.name }))];
  }, [editingTask, tasks]);

  const saving = useRef(false);
  const dirty = useChanged([form, repeat, estimate, notes, notePath, checklist, parentId]);
  const leave = leaveWhen(dirty, onClose);
  const item = editingTask ? taskItem(editingTask) : null;
  useOpened(item, leave);
  useFormLeave("task", leave);
  const submit = async () => {
    if (!form.name.trim() || saving.current) return;
    saving.current = true;
    let saved: boolean;
    const rule = buildRepeat(repeat);
    const details = {
      notes: notes.trim() ? notes : undefined,
      notePath,
      checklist: checklist.length ? checklist : undefined,
      parentId: parentId === NO_PARENT ? undefined : parentId,
    };
    if (editingTask) {
      // Always send repeat, undefined included: updateTask clears the repeat for it.
      // Same for estimateMinutes, notes, checklist and parentId: undefined clears them (notePath too).
      const updates = { ...form, ...details, repeat: rule, estimateMinutes: estimate, completed: editingTask.completed };
      // A date or time change gets an Undo that puts the whole edit back.
      const moved = (["startDate", "startTime", "endDate", "endTime"] as const).some((k) => form[k] !== editingTask[k]);
      saved = await (moved
        ? rescheduleTasks([{ id: editingTask.id, updates }], `${form.name} rescheduled`)
        : updateTask(editingTask.id, updates));
    } else {
      const id = await addTask({ ...form, ...details, completed: false, repeat: rule, estimateMinutes: estimate });
      saved = !!id;
      if (id) linkSent({ id, title: form.name });
    }
    saving.current = saved;
    if (saved) onClose();
  };

  return (
    <ModalDialog onClose={onClose} dirty={dirty} className="p-6 space-y-4 max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-lg tracking-normal">{editingTask ? "Edit Task" : "New Task"}</DialogTitle>
          <IconButton icon={X} label="Close" variant="ghost" onClick={onClose} />
        </div>
        <input
          data-autofocus
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="Task name..."
          className="w-full bg-secondary/50 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/50"
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <div className="space-y-2">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Start</label>
            <div className="flex gap-1">
              <DateField value={form.startDate} aria-label="Start date"
                onChange={(v) => setForm((f) => ({ ...f, startDate: v, endDate: f.endDate < v ? v : f.endDate }))}
                className="flex-1" />
              <TimeField value={form.startTime} aria-label="Start time"
                onChange={(v) => setForm((f) => withStartTime(f, v))}
                className="flex-1 px-2" />
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">End</label>
            <div className="flex gap-1">
              <DateField value={form.endDate} aria-label="End date" min={form.startDate}
                onChange={(v) => setForm((f) => ({ ...f, endDate: v }))}
                className="flex-1" />
              <TimeField value={form.endTime} aria-label="End time"
                onChange={(v) => setForm((f) => ({ ...f, endTime: v }))}
                className="flex-1 px-2" />
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <ThemedSelect value={form.priority} aria-label="Priority"
            onChange={(v) => setForm((f) => ({ ...f, priority: v as Priority }))}
            options={[
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
              { value: "urgent", label: "Urgent" },
            ]}
            className="flex-1" />
          <ThemedSelect value={form.categoryId} aria-label="Category"
            onChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}
            options={taskCategories.map((c) => ({ value: c.id, label: c.name, color: c.color }))}
            className="flex-1" />
        </div>
        <EstimatePicker value={estimate} onChange={setEstimate} />
        <div className="space-y-2">
          <ThemedSelect value={repeat.kind} aria-label="Repeat"
            onChange={(v) => setRepeat((r) => ({ ...r, kind: v as RepeatChoice }))}
            options={repeatOptions} />
          {(repeat.kind === "days" || repeat.kind === "after") && (
            <div className="flex items-center gap-2">
              <label className="text-xs text-muted-foreground">{repeat.kind === "days" ? "Every" : "Due"}</label>
              <NumberInput unstyled min={1} value={repeat.every} aria-label="Days"
                onChange={(e) => setRepeat((r) => ({ ...r, every: Math.max(1, parseInt(e.target.value) || 1) }))}
                className="w-16 bg-secondary/50 rounded-lg px-2 py-1.5 text-sm outline-none" />
              <span className="text-xs text-muted-foreground">
                {`day${repeat.every === 1 ? "" : "s"}`}{repeat.kind === "after" && " after it's done"}
              </span>
            </div>
          )}
          {repeat.kind === "weekly" && (
            <div className="flex gap-1" role="group" aria-label="Weekdays">
              {WEEKDAY_SHORT.map((label, day) => {
                const on = repeat.weekdays.includes(day);
                return (
                  <button key={label} type="button" aria-pressed={on} aria-label={label}
                    onClick={() => setRepeat((r) => ({
                      ...r,
                      weekdays: on ? r.weekdays.filter((d) => d !== day) : [...r.weekdays, day].sort((a, b) => a - b),
                    }))}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                      on ? "bg-primary text-primary-foreground" : "bg-secondary/50 text-muted-foreground hover:text-foreground"
                    }`}>
                    {label.slice(0, 2)}
                  </button>
                );
              })}
            </div>
          )}
          {repeat.kind === "weekly" && repeat.weekdays.length === 0 && (
            <p className="text-[11px] text-muted-foreground">Pick at least one day, or the task won't repeat.</p>
          )}
          {repeat.kind === "monthly" && (
            <p className="text-[11px] text-muted-foreground">
              On the {ordinal(Number(form.startDate.slice(8, 10)))} of each month
              {Number(form.startDate.slice(8, 10)) > 28 ? ", or the last day in shorter months" : ""}.
            </p>
          )}
          {repeat.kind === "after" && (
            <p className="text-[11px] text-muted-foreground">Completing it moves the task forward instead of closing it.</p>
          )}
        </div>
        <div>
          <label htmlFor="task-notes" className="text-xs text-muted-foreground mb-1 block">Notes</label>
          <textarea
            id="task-notes"
            value={notes}
            maxLength={MAX_NOTES}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Details, links, anything to remember…"
            className="w-full bg-secondary/50 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary/50 resize-y"
          />
        </div>
        <div>
          <p className="text-xs text-muted-foreground mb-1">Linked note</p>
          <NotePicker value={notePath} onChange={setNotePath} />
        </div>
        {editingTask && <TopicLinkControl kind="tasks" id={editingTask.id} />}
        {item && <RelatedList item={item} leave={leave} />}
        <div>
          <p className="text-xs text-muted-foreground mb-1">Checklist</p>
          <ChecklistEditor items={checklist} onChange={setChecklist} />
        </div>
        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Subtask of</label>
          {hasChildren ? (
            <p className="text-[11px] text-muted-foreground">This task has subtasks of its own, so it stays at the top level.</p>
          ) : (
            <ThemedSelect value={parentId} aria-label="Subtask of" onChange={setParentId} options={parentOptions} />
          )}
        </div>
        <Button onClick={submit} className="w-full">
          {editingTask ? "Save Changes" : "Add Task"}
        </Button>
    </ModalDialog>
  );
}
