import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
import { changeNote, undoNoteChange, type NoteChange } from "@/lib/obsidian/noteFiles";
import { undoToast } from "@/lib/app/undo";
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
    const undoable = (changes: NoteChange[], done: string, description?: string) =>
      undoToast(
        done,
        () =>
          void run("Could not undo all of it", async () => {
            const undone = await Promise.allSettled(changes.map(undoNoteChange));
            const bad = undone.find((r): r is PromiseRejectedResult => r.status === "rejected");
            if (bad) throw bad.reason;
          }),
        description,
      );
    return { run, change, refresh, undoable };
  }, [client, onChanged]);
}

export type NoteActions = ReturnType<typeof useNoteActions>;
