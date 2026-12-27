import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useNow } from "@/hooks/useOrbitReview";
import { pastDrafts, readDrafts, saveDraft } from "@/lib/todayDraft";
import { toLocalDateStr } from "@/lib/utils";

/**
 * Mounted while Settings → The Orbit → Auto-save daily note is on. Once a day
 * is over (at midnight, or the next time the app opens) its unsaved Today
 * entry is written to that day's note. A failure keeps the draft for the next try.
 */
export default function OrbitDailyAutoSave() {
  const today = toLocalDateStr(useNow());
  const queryClient = useQueryClient();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const [day, draft] of pastDrafts(readDrafts(), today)) {
        if (cancelled) return;
        try {
          await saveDraft(day, draft);
          queryClient.invalidateQueries({ queryKey: ["vault"] });
          toast.success(`Saved the Today entry for ${day}`, { description: draft.path });
        } catch (err) {
          console.warn("[luna] Daily note auto-save failed:", err);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [today, queryClient]);

  return null;
}
