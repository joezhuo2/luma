import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { IconButton } from "@/components/ui/icon-button";
import { splitNote } from "@/lib/frontmatter";
import { formatDay } from "@/lib/mail";
import { readNoteOrNull } from "@/lib/noteFiles";
import { SectionTitle } from "@/modules/jobs/shared";
import { PROSE } from "@/modules/jobs/ui";
import { latestRun, LOG_FILE, PRIORITIES_FILE } from "./routine";

function useNoteText(path: string) {
  return useQuery({ queryKey: ["vault", "routine", path], queryFn: async () => (await readNoteOrNull(path))?.content ?? null }).data ?? null;
}

function bodyOf(raw: string | null): string {
  if (raw === null) return "";
  try {
    return splitNote(raw).body.trim();
  } catch {
    return raw.trim();
  }
}

function NoteCard({ title, detail, text, label, onOpen }: { title: string; detail?: string; text: string; label: string; onOpen: () => void }) {
  return (
    <section aria-label={title} className="glass-card min-w-0 space-y-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <SectionTitle>{title}</SectionTitle>
          {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
        </div>
        <IconButton icon={FileText} label={label} variant="ghost" onClick={onOpen} />
      </div>
      <div className={`${PROSE} max-h-96 overflow-y-auto overscroll-auto break-words scrollbar-thin`}>
        <Markdown>{text}</Markdown>
      </div>
    </section>
  );
}

export function RoutineCards({ folder, onOpen }: { folder: string; onOpen: (path: string) => void }) {
  const logPath = `${folder}/${LOG_FILE}`;
  const prioritiesPath = `${folder}/${PRIORITIES_FILE}`;
  const run = latestRun(useNoteText(logPath));
  const priorities = bodyOf(useNoteText(prioritiesPath));
  if (!run && !priorities) return null;
  return (
    <>
      {run && <NoteCard title="Last run" detail={formatDay(run.day)} text={run.text || "Nothing was written down."} label="Open the log" onOpen={() => onOpen(logPath)} />}
      {priorities && <NoteCard title="Priorities" text={priorities} label="Open the priorities note" onOpen={() => onOpen(prioritiesPath)} />}
    </>
  );
}
