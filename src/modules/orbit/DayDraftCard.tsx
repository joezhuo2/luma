import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, NotebookPen, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import type { CardProps } from "@/components/cards/card";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useRawNote } from "@/hooks/useVault";
import { dailyNotePath, parseToday, pickDailyFolder } from "@/lib/dailyNote";
import { hasDaySection, mergeDay } from "@/lib/dayDraft";
import { changeDay } from "@/lib/noteFiles";
import { estimateSlept } from "@/lib/sleep";
import { orbitStore } from "@/lib/orbitStore";
import { MoodPicker } from "@/modules/orbit/MoodPicker";
import { SleptFields } from "@/modules/orbit/SleptFields";
import { dayDrafts, offerLabel, type DayDraft } from "@/modules/orbit/draftDays";
import { usePcTimes } from "@/modules/orbit/sources";
import { useDayDraft, useOfferedDays } from "@/modules/orbit/useDayDraft";
import { OrbitFrame } from "@/modules/orbit/view";

const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

function DraftSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Writing the draft" className="grid gap-2.5">
      <div className="orbit-skeleton-bar w-full h-32" />
      <div className="orbit-skeleton-bar w-64 h-6" />
      <div className="orbit-skeleton-bar w-full h-6" />
      <div className="orbit-skeleton-bar w-72 h-8" />
      <div className="orbit-skeleton-bar w-full h-14" />
      <div className="orbit-skeleton-bar w-56 h-9" />
    </div>
  );
}

function DraftForm({ wide, day, draft, writing, content, redo }: { wide: boolean; day: string; draft: DayDraft; writing: boolean; content: string | null; redo: () => void }) {
  const queryClient = useQueryClient();
  const times = usePcTimes().data;
  const [saving, setSaving] = useState(false);
  const entry = useMemo(() => parseToday(content ?? ""), [content]);
  const estimate = useMemo(() => estimateSlept(times, day), [times, day]);
  const slept = draft.slept !== undefined ? draft.slept : (entry.slept ?? estimate);
  const edit = (patch: Partial<DayDraft>) => dayDrafts.edit(day, patch);
  const busy = writing || saving;

  const accept = async () => {
    setSaving(true);
    try {
      const { path } = await changeDay(
        day,
        (now) => ({
          ...now,
          ...(draft.mood !== undefined && { mood: draft.mood }),
          ...(draft.moodTags && { moodTags: draft.moodTags }),
          slept: draft.slept !== undefined ? draft.slept : (now.slept ?? estimate),
        }),
        (raw) => mergeDay(raw, draft.text, draft.notes),
      );
      dayDrafts.finish(day);
      void queryClient.invalidateQueries({ queryKey: ["vault"] });
      void queryClient.invalidateQueries({ queryKey: ["vault-edit", path], exact: true });
      toast.success(`Saved to the note for ${longDate(day)}`, { description: path });
    } catch (err) {
      toast.error("Could not save the day", { description: err instanceof Error ? err.message : String(err) });
      setSaving(false);
    }
  };

  const dismiss = () => {
    dayDrafts.finish(day);
    toast(`Skipped ${longDate(day)}`, { action: { label: "Undo", onClick: () => dayDrafts.reopen(day, draft) } });
  };

  const about = [
    draft.missing.length > 0 && `Not included: ${draft.missing.join(", ")}.`,
    draft.aiFailed && "The AI did not answer, so this is the plain list.",
  ].filter(Boolean);

  return (
    <form
      className={`grid min-w-0 gap-x-6 gap-y-2.5 ${wide ? "grid-cols-2" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        void accept();
      }}
    >
      <label className="grid content-start gap-1">
        <span className="text-xs text-muted-foreground">{draft.by === "ai" ? "Draft, written by your assistant" : "Draft, from what your apps recorded"}</span>
        <textarea
          data-private
          value={draft.text}
          onChange={(e) => edit({ text: e.target.value, edited: true })}
          rows={Math.min(12, Math.max(5, draft.text.split("\n").length + 1))}
          maxLength={8000}
          placeholder="Nothing was recorded this day. Write a line yourself, or skip it."
          className="orbit-textarea"
          disabled={busy}
        />
        {about.length > 0 && <span className="text-[11px] text-muted-foreground">{about.join(" ")}</span>}
      </label>
      <div className="grid min-w-0 content-start gap-2.5">
        <MoodPicker
          mood={draft.mood !== undefined ? draft.mood : entry.mood}
          tags={draft.moodTags ?? entry.moodTags}
          onMood={(mood) => edit({ mood })}
          onTags={(moodTags) => edit({ moodTags })}
          disabled={busy}
        />
        <SleptFields day={day} value={slept} onChange={(next) => edit({ slept: next })} disabled={busy} />
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">Extra notes (optional)</span>
          <textarea
            value={draft.notes}
            onChange={(e) => edit({ notes: e.target.value })}
            rows={2}
            maxLength={4000}
            placeholder="Anything your apps could not see"
            className="orbit-textarea"
            disabled={busy}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="orbit-button" disabled={busy}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
            Accept
          </button>
          <GlassTip label="Write the draft again" hint={draft.edited ? "Replaces your changes to the draft" : "Reads your apps again"} tone="orbit">
            <button type="button" className="orbit-button orbit-button-ghost" onClick={redo} disabled={busy}>
              <RotateCcw className={`w-4 h-4 ${writing ? "animate-spin" : ""}`} aria-hidden="true" />
              Redo
            </button>
          </GlassTip>
          <GlassTip label="Skip this day" hint="Nothing is written to its note" tone="orbit">
            <button type="button" className="orbit-button orbit-button-ghost" onClick={dismiss} disabled={busy}>
              <X className="w-4 h-4" aria-hidden="true" />
              Dismiss
            </button>
          </GlassTip>
        </div>
      </div>
    </form>
  );
}

const landOnToday = () => orbitStore.land("today");

export function DayDraftCard({ w }: Partial<CardProps>) {
  const { on, days, now, notes } = useOfferedDays();
  const day = days[0] ?? null;
  const path = useMemo(() => {
    if (!day || !notes.data) return null;
    const all = notes.data.notes.map((n) => n.path);
    const at = dailyNotePath(pickDailyFolder(all), day);
    return all.includes(at) ? at : null;
  }, [day, notes.data]);
  const raw = useRawNote(path);

  const written = !!day && !!raw.data && hasDaySection(raw.data.content);
  useEffect(() => {
    if (written && day) dayDrafts.finish(day);
  }, [written, day]);

  const known = !!day && !notes.isLoading && !raw.isLoading && !written;
  const { draft, writing, redo } = useDayDraft(known ? day : null);

  return (
    <OrbitFrame
      icon={NotebookPen}
      fixed
      land={landOnToday}
      actions={
        day && (
          <span className="truncate text-[11px] text-muted-foreground">
            {offerLabel(day, now)} · {longDate(day)}
            {days.length > 1 && ` · ${days.length - 1} more after this`}
          </span>
        )
      }
    >
      {!day ? (
        <p className="orbit-empty">
          {!on ? "Day drafts are switched off in Settings." : notes.isError ? "Your notes could not be read. Connect a vault in Settings." : "No day is waiting for its draft."}
        </p>
      ) : known && draft ? (
        <DraftForm key={day} wide={(w ?? 1) > 1} day={day} draft={draft} writing={writing} content={raw.data?.content ?? null} redo={redo} />
      ) : (
        <DraftSkeleton />
      )}
    </OrbitFrame>
  );
}

export default DayDraftCard;
