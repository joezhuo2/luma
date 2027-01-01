import { useId, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { MicButton } from "@/components/MicButton";
import { Button } from "@/components/ui/button";
import { DateField, ThemedSelect } from "@/components/ui/field-controls";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { askAi } from "@/lib/ai/ai";
import { useAssistantAi } from "@/lib/settings/assistantSettings";
import { toLocalDateStr } from "@/lib/utils";
import { errorText } from "@/modules/observatory/errorText";
import { WAITING_OPTIONS } from "./JobDialog";
import { debriefInput, parseDebrief, type Debrief as Notes } from "./jobsAi";
import { localNow } from "./noteBody";
import { AssistantHint, Field, SectionTitle } from "./shared";
import { useStored } from "@/lib/data/stored";
import type { Job, JobEdit, JobFields, Waiting } from "./model";

const EMPTY = { text: "", notes: null as Notes | null };

export function Debrief({ job, onSave }: { job: Job; onSave: (edit: JobEdit) => Promise<boolean> }) {
  const id = useId();
  const ai = useAssistantAi("voyage");
  const [draft, setDraft] = useStored(`luna-jobs-debrief:${job.path}`, EMPTY);
  const [busy, setBusy] = useState<"" | "sorting" | "saving">("");
  const { text, notes } = draft;
  const setNotes = (patch: Partial<Notes>) => setDraft((d) => ({ ...d, notes: d.notes && { ...d.notes, ...patch } }));

  const sort = async () => {
    if (!ai) return;
    setBusy("sorting");
    try {
      const today = toLocalDateStr();
      const sorted = parseDebrief(await askAi(debriefInput(ai, job, text, today)), today);
      setDraft((d) => ({ ...d, notes: sorted }));
    } catch (err) {
      toast.error("Could not sort your notes", { description: `${errorText(err)}. You can still save them as written.` });
    }
    setBusy("");
  };

  const save = async (log: string, extra: Partial<JobFields>) => {
    setBusy("saving");
    const past = job.call_at && job.call_at < localNow();
    const saved = await onSave({ log, fields: { last_contact: toLocalDateStr(), ...(past ? { call_at: "" } : {}), ...extra } });
    if (saved) setDraft(null);
    setBusy("");
  };

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-2">
      <SectionTitle id={`${id}-title`}>Talk about how it went</SectionTitle>
      <div className="flex items-start gap-2">
        <Textarea
          data-private
          aria-label="How it went"
          value={text}
          rows={3}
          maxLength={20_000}
          placeholder="Who you spoke to, what they said, what happens next"
          readOnly={!!busy}
          onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
          className="flex-1"
        />
        <MicButton disabled={!!busy} onText={(said) => setDraft((d) => ({ ...d, text: [d.text.trim(), said.trim()].filter(Boolean).join("\n") }))} />
      </div>
      {notes ? (
        <div className="space-y-3 rounded-lg border border-border/60 bg-background/30 p-3">
          <Field label="Log, one line per point" htmlFor={`${id}-log`}>
            <Textarea id={`${id}-log`} data-private value={notes.log} rows={Math.min(8, notes.log.split("\n").length + 1)} onChange={(e) => setNotes({ log: e.target.value })} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Next step" htmlFor={`${id}-next`}>
              <Input id={`${id}-next`} data-private value={notes.next} maxLength={300} onChange={(e) => setNotes({ next: e.target.value })} />
            </Field>
            <Field label="Next step by">
              <DateField aria-label="Next step by" value={notes.next_date} clearable onChange={(next_date) => setNotes({ next_date })} />
            </Field>
            <Field label="Who owes a reply">
              <ThemedSelect aria-label="Who owes a reply" value={notes.waiting_on} onChange={(v) => setNotes({ waiting_on: v as Waiting })} options={WAITING_OPTIONS} />
            </Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setDraft((d) => ({ ...d, notes: null }))}>
              Back to my words
            </Button>
            <Button size="sm" disabled={!!busy || !notes.log.trim()} onClick={() => void save(notes.log, { next: notes.next.trim(), next_date: notes.next_date, waiting_on: notes.waiting_on })}>
              {busy === "saving" ? "Saving..." : "Save to the note"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {ai ? <span /> : <AssistantHint what="Your words are saved as written." />}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={ai ? "ghost" : "default"} disabled={!!busy || !text.trim()} onClick={() => void save(text, {})}>
              {busy === "saving" ? "Saving..." : "Save as written"}
            </Button>
            {ai && (
              <Button size="sm" disabled={!!busy || !text.trim()} onClick={() => void sort()}>
                {busy === "sorting" ? <Loader2 className="motion-safe:animate-spin" /> : <Sparkles />} {busy === "sorting" ? "Sorting..." : "Sort into notes"}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
