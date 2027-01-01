import type { SignalFolders } from "./folders";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { LINE_PX } from "@/components/cards/cardRows";
import { Markdown } from "@/components/Markdown";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import type { CardSize } from "@/lib/cards/cardLayout";
import { splitNote } from "@/lib/obsidian/frontmatter";
import { formatDay } from "@/lib/mail/mail";
import { readNoteOrNull } from "@/lib/obsidian/noteFiles";
import { PROSE } from "@/modules/jobs/ui";
import { errorText } from "@/modules/observatory/errorText";
import { latestRun, LOG_FILE, PRIORITIES_FILE } from "./routine";

function bodyOf(raw: string | null): string {
  if (raw === null) return "";
  try {
    return splitNote(raw).body.trim();
  } catch {
    return raw.trim();
  }
}

const plainLines = (text: string) =>
  text
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*(?:#+|>|[-*]|\d+\.)\s+/, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\*\*|`/g, "")
        .trim(),
    )
    .filter(Boolean);

export const ShortNote = ({ w, h, detail, text }: CardSize & { detail?: string; text: string }) => (
  <CardSections w={detail ? w : 1} h={h} topPx={detail ? LINE_PX : 0} top={detail && <p className="h-6 truncate text-sm text-muted-foreground">{detail}</p>} items={plainLines(text)} row={(line) => <CardLine key={line}>{line}</CardLine>} />
);

function NotePanel({ path, open, empty, size, onOpen, children }: { size?: CardSize; path: string; open: string; empty: string; onOpen: (path: string) => void; children: (raw: string | null) => { detail?: string; text: string } | null }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["vault", "routine", path], queryFn: async () => (await readNoteOrNull(path))?.content ?? null });
  if (isLoading) return <SkeletonLines count={6} />;
  if (error) return <p role="alert" className="text-sm text-destructive">This note could not be read. {errorText(error)}</p>;
  const shown = children(data ?? null);
  if (!shown) return <p className="text-sm text-muted-foreground">{empty}</p>;
  if (size?.h === 1) return <ShortNote {...size} {...shown} />;
  return (
    <PanelBody detail={shown.detail} open={open} onOpen={() => onOpen(path)}>
      <div className={PROSE}>
        <Markdown>{shown.text}</Markdown>
      </div>
    </PanelBody>
  );
}

export function PanelBody({ detail, open, onOpen, children }: { detail?: string; open?: string; onOpen: () => void; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground" aria-live="polite">{detail}</p>
        {open && <IconButton icon={FileText} label={open} variant="ghost" onClick={onOpen} />}
      </div>
      {children}
    </div>
  );
}

interface Props {
  folders: SignalFolders;
  onOpen: (path: string) => void;
  size?: CardSize;
}

export const LastRun = ({ folders, onOpen, size, file = LOG_FILE }: Props & { file?: string }) => (
  <NotePanel path={`${folders.shared}/${file}`} open="Open the log" empty="No run yet. Press Run today and what it decided shows here." size={size} onOpen={onOpen}>
    {(raw) => {
      const run = latestRun(raw);
      return run && { detail: formatDay(run.day), text: run.text || "Nothing was written down." };
    }}
  </NotePanel>
);

export const Priorities = ({ folders, onOpen, size }: Props) => (
  <NotePanel path={`${folders.shared}/${PRIORITIES_FILE}`} open="Open the priorities note" empty="No priorities yet. Run today makes the note, then you fill in your goal and pace." size={size} onOpen={onOpen}>
    {(raw) => {
      const text = bodyOf(raw);
      return text ? { text } : null;
    }}
  </NotePanel>
);
