import { useId, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { DateField, ThemedSelect } from "@/components/ui/field-controls";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { Textarea } from "@/components/ui/textarea";
import { toLocalDateStr } from "@/lib/utils";
import { Field } from "./shared";
import { useStored } from "@/lib/data/stored";
import { cardName, isSent, ROUND_LABEL, STATE_LABEL, STATES, type Card, type State } from "./tracker";

export interface StateChange {
  state: State;
  round: number;
  day: string;
  note: string;
}

const MIN_ROUND: Partial<Record<State, number>> = { interviewing: 1, offer: 4 };

export function StateDialog({ card, onSave, onClose }: { card: Card; onSave: (change: StateChange) => Promise<boolean>; onClose: () => void }) {
  const id = useId();
  const [edits, setEdits] = useStored<Partial<StateChange>>(`luna-jobs-state:${card.key}`, {});
  const [saving, setSaving] = useState(false);
  const form: StateChange = { state: card.state, round: card.round, day: toLocalDateStr(), note: "", ...edits };
  const sent = isSent(form.state);
  const least = MIN_ROUND[form.state] ?? 0;
  const round = sent ? Math.max(form.round, least) : card.round;
  const set = (patch: Partial<StateChange>) => setEdits((now) => ({ ...now, ...patch }));
  const close = () => {
    setEdits(null);
    onClose();
  };

  return (
    <ModalDialog onClose={onClose} locked={saving} className="max-w-md p-5">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setSaving(true);
          void onSave({ ...form, round, note: form.note.trim() }).then((ok) => (ok ? close() : setSaving(false)));
        }}
      >
        <div className="min-w-0">
          <DialogPrimitive.Title className="text-base font-semibold">Update state</DialogPrimitive.Title>
          <p data-private className="truncate text-xs text-muted-foreground" title={cardName(card)}>
            {cardName(card)}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="State">
            <ThemedSelect aria-label="State" value={form.state} options={STATES.map((s) => ({ value: s, label: STATE_LABEL[s] }))} onChange={(v) => set({ state: v as State })} />
          </Field>
          <Field label="Date">
            <DateField aria-label="Date" value={form.day} disabled={!sent} onChange={(day) => set({ day })} />
          </Field>
          {sent && form.state !== "offer" && (
            <Field label="Furthest round" className="sm:col-span-2">
              <ThemedSelect aria-label="Furthest round" value={String(round)} options={ROUND_LABEL.map((label, n) => ({ value: String(n), label })).slice(least, 4)} onChange={(v) => set({ round: Number(v) })} />
            </Field>
          )}
          <Field label="Note" htmlFor={`${id}-note`} className="sm:col-span-2">
            <Textarea id={`${id}-note`} data-private rows={2} maxLength={1000} value={form.note} onChange={(e) => set({ note: e.target.value })} className="resize-none" />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? "Saving..." : "Save state"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
