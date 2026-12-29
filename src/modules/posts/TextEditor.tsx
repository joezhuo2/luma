import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useStored } from "@/modules/jobs/stored";
import { POST_LIMIT, postLength, type Platform } from "./model";
import { Counter } from "./PostEditor";

export function TextEditor({ id, label = "Response", platform, text, canBeEmpty = false, onSave, onClose }: { id: string; label?: string; platform: Platform; text: string; canBeEmpty?: boolean; onSave: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [edit, setEdit] = useStored<string | null>(`luna-posts-answer:${id}`, null);
  const [saving, setSaving] = useState(false);
  const value = edit ?? text;
  const tooLong = platform === "linkedin" && postLength(platform, value) > POST_LIMIT.linkedin;
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        const saved = await onSave(value.trim());
        setSaving(false);
        if (!saved) return;
        setEdit(null);
        onClose();
      }}
    >
      <Textarea autoFocus aria-label={label} rows={Math.min(12, Math.max(3, value.split("\n").length + 1))} value={value} onChange={(e) => setEdit(e.target.value)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Counter platform={platform} text={value} />
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setEdit(null);
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving || (!canBeEmpty && !value.trim()) || tooLong}>
            Save
          </Button>
        </div>
      </div>
    </form>
  );
}
