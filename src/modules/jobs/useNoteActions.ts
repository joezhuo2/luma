import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { changeNote, undoNoteChange, type NoteChange } from "@/lib/noteFiles";
import { undoToast } from "@/lib/undo";
import { errorText } from "@/modules/observatory/errorText";

export function useNoteActions(onChanged?: () => void) {
  const client = useQueryClient();
  return useMemo(() => {
    const refresh = async () => {
      onChanged?.();
      await client.invalidateQueries({ queryKey: ["vault"] });
    };
    const run = async <T,>(failed: string, work: () => Promise<T>): Promise<T | null> => {
      try {
        return await work();
      } catch (err) {
        toast.error(failed, { description: errorText(err) });
        return null;
      } finally {
        await refresh();
      }
    };
    const change = async (path: string, edit: (raw: string | null) => string, done?: string): Promise<NoteChange | null> => {
      const saved = await run("Could not save the note", () => changeNote(path, edit));
      if (saved && done) undoToast(done, () => void run("Could not undo that", () => undoNoteChange(saved)));
      return saved;
    };
    return { run, change, refresh };
  }, [client, onChanged]);
}

export type NoteActions = ReturnType<typeof useNoteActions>;
