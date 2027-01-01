import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useVaultNotes } from "@/hooks/useVault";
import { pastDrafts, readDrafts, saveDraft, writeDraft, type TodayDraft } from "@/lib/orbit/todayDraft";
import { undoToast } from "@/lib/app/undo";
import { errorText } from "@/lib/values";

const dayName = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

export function PastDrafts({ today }: { today: string }) {
  const queryClient = useQueryClient();
  const notes = useVaultNotes({ limit: 1_000_000 }).data;
  const [drafts, setDrafts] = useState(() => pastDrafts(readDrafts(), today));
  const [saving, setSaving] = useState<string | null>(null);
  const refresh = () => setDrafts(pastDrafts(readDrafts(), today));
  useEffect(refresh, [today, notes]);

  const save = async (day: string, draft: TodayDraft) => {
    setSaving(day);
    try {
      await saveDraft(day, draft);
      toast.success(`Saved to the note for ${dayName(day)}`, { description: draft.path });
      void queryClient.invalidateQueries({ queryKey: ["vault"] });
    } catch (err) {
      toast.error("Could not save the entry. Try again.", { description: errorText(err) });
    }
    setSaving(null);
    refresh();
  };

  const discard = (day: string, draft: TodayDraft) => {
    writeDraft(day, null);
    refresh();
    undoToast(`Entry for ${dayName(day)} discarded`, () => {
      writeDraft(day, draft);
      refresh();
    });
  };

  return drafts.map(([day, draft]) => (
    <div key={day} className="orbit-hint flex flex-wrap items-center gap-2 mb-3">
      <p className="flex-1 min-w-[12rem]">
        Unsaved entry from {dayName(day)}
        {(draft.entry.focus || draft.entry.reflection) && `: ${draft.entry.focus || draft.entry.reflection}`}
      </p>
      <Button size="sm" variant="ghost" disabled={saving !== null} onClick={() => discard(day, draft)}>
        Discard
      </Button>
      <Button size="sm" disabled={saving !== null} onClick={() => void save(day, draft)}>
        Save
      </Button>
    </div>
  ));
}
