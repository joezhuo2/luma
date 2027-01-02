import { useState } from "react";
import { useChanged } from "@/hooks/useChanged";
import { useDraft } from "@/hooks/useDraft";
import { IconButton } from "@/components/ui/icon-button";
import { TopicLinkControl } from "@/modules/observatory/TopicLinkControl";
import { AlertTriangle, Loader2, X, Copy } from "lucide-react";
import { RelatedList } from "@/components/links/Related";
import { leaveWhen, useFormLeave, useOpened } from "@/lib/items/openItem";
import { eventItem } from "@/lib/items/itemSources";
import { toast } from "@/lib/app/toast";
import { undoToast } from "@/lib/app/undo";
import { fromMinutes, toMinutes } from "@/lib/calendar/timeGrid";
import { withStartTime } from "@/lib/tasks/autoEndTime";
import { DateField, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { NumberInput } from "@/components/ui/number-input";
import { Button } from "@/components/ui/button";
import { DialogTitle } from "@/components/ui/dialog";
import { ModalDialog } from "@/components/ui/modal-dialog";
import {
  type CalendarEvent,
  type EventScope,
  type RecurrenceFreq,
  buildRecurrence,
  localTimeZone,
  parseRecurrence,
  useCreateEvent,
  useUpdateEvent,
} from "@/hooks/useGoogleCalendar";
import { eventInputOf } from "./eventText";

const FIELD_CLASS =
  "w-full bg-secondary/50 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-1 focus:ring-primary/50";

const firstInstanceId = (event: CalendarEvent, repeats: boolean) => {
  if (!repeats || event.recurringEventId) return event.id;
  const at = event.allDay ? event.startDate : new Date(event.startISO).toISOString().slice(0, 19) + "Z";
  return `${event.id}_${at.replace(/[-:]/g, "")}`;
};

export function EventForm({
  calendarId,
  editingEvent,
  defaultDate,
  defaultTime,
  defaultEndTime,
  onClose,
}: {
  calendarId: string;
  editingEvent: CalendarEvent | null;
  defaultDate: string;
  /** Start time for a new event, e.g. the slot clicked in the week view. */
  defaultTime?: string;
  defaultEndTime?: string;
  onClose: () => void;
}) {
  const newStart = defaultTime ?? "09:00";
  // An hour long, without running past midnight.
  const newEnd = defaultEndTime ?? fromMinutes(Math.min(toMinutes(newStart) + 60, 23 * 60 + 59));
  const create = useCreateEvent();
  const update = useUpdateEvent();
  const { draft, saved: linkSent } = useDraft("event");
  const initialRecurrence = parseRecurrence(editingEvent?.recurrence ?? null);

  const [form, setForm] = useState({
    summary: editingEvent?.summary ?? draft?.summary ?? "",
    description: editingEvent?.description ?? draft?.description ?? "",
    location: editingEvent?.location ?? "",
    allDay: editingEvent?.allDay ?? false,
    startDate: editingEvent?.startDate || defaultDate,
    startTime: editingEvent?.startTime || newStart,
    endDate: editingEvent?.endDate || defaultDate,
    endTime: editingEvent?.endTime || newEnd,
    freq: initialRecurrence.freq as RecurrenceFreq,
    until: initialRecurrence.until,
    interval: initialRecurrence.interval,
  });
  const [scope, setScope] = useState<EventScope>("single");
  // An instance carries no RRULE of its own, so leaving recurrence untouched
  // must send `undefined` — sending null would wipe the whole series.
  const [recurrenceTouched, setRecurrenceTouched] = useState(false);

  const [copying, setCopying] = useState(false);
  const editing = copying ? null : editingEvent;
  const isSeriesInstance = Boolean(editing?.recurringEventId);
  const showRecurrence = !isSeriesInstance || scope === "all";
  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const valid = form.summary.trim().length > 0;

  const dirty = useChanged(form);
  const leave = leaveWhen(dirty || pending, onClose);
  const item = editing && eventItem(editing);
  useOpened(item, leave);
  useFormLeave("event", leave);
  const submit = () => {
    if (!valid || pending) return;

    const recurrence =
      !showRecurrence || (isSeriesInstance && !recurrenceTouched)
        ? undefined
        : buildRecurrence(form.allDay && form.freq === "HOURLY" ? "DAILY" : form.freq, form.until || undefined, form.interval, form.allDay);

    const input = {
      summary: form.summary,
      description: form.description,
      location: form.location,
      allDay: form.allDay,
      startDate: form.startDate,
      startTime: form.allDay ? "" : form.startTime,
      endDate: form.endDate,
      endTime: form.allDay ? "" : form.endTime,
      timeZone: localTimeZone(),
      recurrence,
    };

    if (editing) {
      const target = {
        calendarId,
        eventId: editing.id,
        scope,
        recurringEventId: editing.recurringEventId,
      };
      update.mutate(
        { ...target, input },
        {
          onSuccess: () => {
            const description =
              scope === "all" ? "Applied to every occurrence." : undefined;
            const before = eventInputOf(editing, recurrence);
            if (before) {
              undoToast(
                "Event updated",
                () => {
                  update
                    .mutateAsync({ ...target, input: before })
                    .catch((err: Error) =>
                      toast.error("Could not undo the edit", { description: err.message }),
                    );
                },
                description,
              );
            } else {
              toast.success("Event updated", { description });
            }
            onClose();
          },
        },
      );
    } else {
      create.mutate(
        { calendarId, input },
        {
          onSuccess: ({ event }) => {
            toast.success("Event created");
            if (event) linkSent({ id: firstInstanceId(event, !!recurrence?.length), title: form.summary, meta: { calendarId: event.calendarId, date: event.startDate } });
            onClose();
          },
        },
      );
    }
  };

  return (
    <ModalDialog onClose={onClose} locked={pending} dirty={dirty} className="p-6 space-y-4 max-w-md max-h-[85vh] overflow-y-auto scrollbar-thin">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-lg tracking-normal">
            {editing ? "Edit Event" : copying ? "Copy Event" : "New Event"}
          </DialogTitle>
          <IconButton icon={X} label="Close" variant="ghost" onClick={onClose} />
        </div>

        <input
          data-autofocus
          value={form.summary}
          onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
          placeholder="Event title..."
          className={FIELD_CLASS}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />

        {isSeriesInstance && (
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground block">
              This change applies to
            </label>
            <div className="flex glass-card p-0.5 rounded-lg">
              {(
                [
                  ["single", "This event"],
                  ["all", "All events"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setScope(value)}
                  className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    scope === value
                      ? "text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {scope === "all" && (
              <p className="text-[11px] text-muted-foreground">
                Editing the series moves every occurrence, including past ones.
              </p>
            )}
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={form.allDay}
            onChange={(e) => setForm((f) => ({ ...f, allDay: e.target.checked }))}
            className="accent-primary w-3.5 h-3.5"
          />
          All day
        </label>

        <div className="space-y-2">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">
              Start
            </label>
            <div className="flex gap-1">
              <DateField
                value={form.startDate}
                aria-label="Start date"
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    startDate: v,
                    endDate: f.endDate < v ? v : f.endDate,
                  }))
                }
                className="flex-1"
              />
              {!form.allDay && (
                <TimeField
                  value={form.startTime}
                  aria-label="Start time"
                  onChange={(v) => setForm((f) => withStartTime(f, v))}
                  className="flex-1 px-2"
                />
              )}
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">End</label>
            <div className="flex gap-1">
              <DateField
                value={form.endDate}
                aria-label="End date"
                min={form.startDate}
                onChange={(v) => setForm((f) => ({ ...f, endDate: v }))}
                className="flex-1"
              />
              {!form.allDay && (
                <TimeField
                  value={form.endTime}
                  aria-label="End time"
                  onChange={(v) => setForm((f) => ({ ...f, endTime: v }))}
                  className="flex-1 px-2"
                />
              )}
            </div>
          </div>
        </div>

        <input
          value={form.location}
          onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
          placeholder="Location (optional)"
          className={FIELD_CLASS}
        />

        <textarea
          value={form.description}
          onChange={(e) =>
            setForm((f) => ({ ...f, description: e.target.value }))
          }
          placeholder="Description (optional)"
          rows={3}
          className={`${FIELD_CLASS} resize-none scrollbar-thin`}
        />

        {showRecurrence && (
          <div className="flex gap-2">
            <ThemedSelect
              value={form.freq}
              aria-label="Repeat"
              onChange={(v) => {
                setRecurrenceTouched(true);
                setForm((f) => ({ ...f, freq: v as RecurrenceFreq }));
              }}
              options={[
                { value: "NONE", label: "Does not repeat" },
                ...(form.allDay ? [] : [{ value: "HOURLY", label: "Hourly" }]),
                { value: "DAILY", label: "Daily" },
                { value: "WEEKLY", label: "Weekly" },
                { value: "MONTHLY", label: "Monthly" },
                { value: "YEARLY", label: "Yearly" },
              ]}
              className="flex-1"
            />
            {form.freq === "HOURLY" && !form.allDay && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>every</span>
                <NumberInput
                  unstyled
                  min={1}
                  max={23}
                  value={form.interval}
                  aria-label="Hours between repeats"
                  onChange={(e) => {
                    setRecurrenceTouched(true);
                    setForm((f) => ({ ...f, interval: Math.min(23, Math.max(1, parseInt(e.target.value) || 1)) }));
                  }}
                  className={`${FIELD_CLASS} w-16`}
                />
                <span>h</span>
              </div>
            )}
            {form.freq !== "NONE" && (
              <DateField
                value={form.until}
                min={form.startDate}
                clearable
                placeholder="Repeat until…"
                title="Repeat until (optional)"
                aria-label="Repeat until"
                onChange={(v) => {
                  setRecurrenceTouched(true);
                  setForm((f) => ({ ...f, until: v }));
                }}
                className="flex-1"
              />
            )}
          </div>
        )}

        {editing && <TopicLinkControl kind="events" id={editing.id} />}

        {item && <RelatedList item={item} leave={leave} />}

        {error && (
          // Keep the dialog open on failure so nothing typed is ever lost.
          <div className="flex items-start gap-2 rounded-lg p-3 bg-destructive/10 border border-destructive/20">
            <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
            <p className="text-xs text-destructive">{error.message}</p>
          </div>
        )}

        <Button
          onClick={submit}
          disabled={!valid || pending}
          className="w-full"
        >
          {pending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
          {editing ? "Save Changes" : copying ? "Add Copy" : "Add Event"}
        </Button>
        {editing && (
          <Button type="button" variant="ghost" className="w-full" onClick={() => setCopying(true)} disabled={pending} title="Make a copy: change the day or time, then add it">
            <Copy /> Duplicate
          </Button>
        )}
    </ModalDialog>
  );
}
