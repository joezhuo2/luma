import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/modules/jobs/shared";
import { useStored } from "@/modules/jobs/stored";
import type { Reel, ReelFields } from "./model";

const FIELDS = [
  { key: "text", label: "Caption", rows: 4 },
  { key: "hook", label: "Hook", rows: 1 },
  { key: "plan", label: "Plan", rows: 4 },
  { key: "keyword", label: "Word to comment", rows: 0 },
  { key: "project", label: "Project", rows: 0 },
  { key: "pinned_comment", label: "Pinned comment", rows: 2 },
  { key: "link_message", label: "Message with the link", rows: 2 },
  { key: "location", label: "Location", rows: 0 },
  { key: "collaborators", label: "Collaborators", rows: 0 },
  { key: "ai_label", label: "AI label", rows: 0 },
  { key: "best_time", label: "Best time", rows: 0 },
  { key: "alt_text", label: "Alt text", rows: 2 },
] as const;

type Form = Record<(typeof FIELDS)[number]["key"], string>;

export function ReelEditor({ reel, onSave, onClose }: { reel: Reel; onSave: (fields: Partial<ReelFields>, caption: string) => Promise<boolean>; onClose: () => void }) {
  const id = useId();
  const [edits, setEdits] = useStored<Partial<Form>>(`luna-posts-reel:${reel.path}`, {});
  const [saving, setSaving] = useState(false);
  const shown = FIELDS.filter((f) => f.key !== "plan" || !reel.video);
  const close = () => {
    setEdits(null);
    onClose();
  };
  return (
    <form
      aria-label="Edit the reel"
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const { text, ...fields } = edits;
        setSaving(true);
        const saved = await onSave(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()])), text ?? reel.text);
        setSaving(false);
        if (saved) close();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {shown.map(({ key, label, rows }) => {
          const props = { id: `${id}-${key}`, value: edits[key] ?? reel[key], onChange: (e: { target: { value: string } }) => setEdits((now) => ({ ...now, [key]: e.target.value })) };
          return (
            <Field key={key} label={label} htmlFor={props.id} className={rows ? "sm:col-span-2" : ""}>
              {rows ? <Textarea rows={rows} className="min-h-0" {...props} /> : <Input {...props} />}
            </Field>
          );
        })}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}
