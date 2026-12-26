import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, m } from "framer-motion";
import { Check, Loader2, NotebookPen, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useRawNote, useVaultNotes } from "@/hooks/useVault";
import { dailyNotePath, parseToday, pickDailyFolder } from "@/lib/dailyNote";
import { hasDaySection, mergeDay } from "@/lib/dayDraft";
import { changeDay } from "@/lib/noteFiles";
import { estimateSlept } from "@/lib/sleep";
import { addDays } from "@/lib/utils";
import { MoodPicker } from "@/modules/orbit/MoodPicker";
import { SleptFields } from "@/modules/orbit/SleptFields";
import { dayDrafts, daysToOffer, offerLabel, runningDay, useDayDrafts, useOfferClock, type DayDraft } from "@/modules/orbit/draftDays";
import { usePcTimes } from "@/modules/orbit/sources";
import { useDayDraft } from "@/modules/orbit/useDayDraft";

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

function DraftForm({ day, draft, writing, content, redo }: { day: string; draft: DayDraft; writing: boolean; content: string | null; redo: () => void }) {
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
      className="grid gap-2.5 min-w-0"
      onSubmit={(e) => {
        e.preventDefault();
        void accept();
      }}
    >
      <label className="grid gap-1">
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
    </form>
  );
}

function Offer() {
  const { since, done } = useDayDrafts();
  const now = useOfferClock();
  useEffect(() => dayDrafts.begin(addDays(runningDay(now), -1)), [now]);

  const days = daysToOffer(now, { since, done });
  const notes = useVaultNotes({ limit: 1_000_000 });
  const day = notes.isError ? null : (days[0] ?? null);
  const path = useMemo(() => {
    if (!day || !notes.data) return null;
    const all = notes.data.notes.map((n) => n.path);
    const at = dailyNotePath(pickDailyFolder(all), day);
    return all.includes(at) ? at : null;
  }, [day, notes.data]);
  const raw = useRawNote(path);

  // Written up already, on another device or before this one forgot.
  const written = !!day && !!raw.data && hasDaySection(raw.data.content);
  useEffect(() => {
    if (written && day) dayDrafts.finish(day);
  }, [written, day]);

  const known = !!day && !notes.isLoading && !raw.isLoading && !written;
  const { draft, writing, redo } = useDayDraft(known ? day : null);

  return (
    <AnimatePresence initial={false}>
      {day && (
        <m.div
          key="draft"
          initial={{ height: 0, overflow: "hidden" }}
          animate={{ height: "auto", transitionEnd: { overflow: "visible" } }}
          exit={{ height: 0, overflow: "hidden" }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        >
          <div className="pb-5">
            <section className="orbit-card orbit-today" aria-labelledby="orbit-day-draft">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="orbit-card-title">
                  <NotebookPen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span id="orbit-day-draft">{offerLabel(day, now)}, written for you</span>
                </h2>
                <span className="text-[11px] text-muted-foreground">
                  {longDate(day)}
                  {days.length > 1 && ` · ${days.length - 1} more after this`}
                </span>
              </div>
              {known && draft ? <DraftForm key={day} day={day} draft={draft} writing={writing} content={raw.data?.content ?? null} redo={redo} /> : <DraftSkeleton />}
            </section>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

/** One day's draft for the daily note, to fix, accept or dismiss. Hidden while the drafts are switched off or no day is waiting. */
export function DayDraftCard() {
  return useDayDrafts().on ? <Offer /> : null;
}
