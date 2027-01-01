import { Button } from "@/components/ui/button";
import { lazy, memo, Suspense, useEffect, useMemo, useState } from "react";
import { m } from "framer-motion";
import { AlertTriangle, FileText, FileX, Pencil, Pin, PinOff } from "lucide-react";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { recordRecent } from "@/lib/items/recents";
import { useVaultNote, vaultErrorCode, type VaultNote } from "@/hooks/useVault";
import { Markdown } from "@/components/Markdown";
import { useOpened } from "@/lib/items/openItem";
import { resolveWikilinks } from "@/lib/obsidian/wikilinks";

// CodeMirror is only needed once someone edits, so it stays out of the main bundle.
const NoteEditor = lazy(() => import("./NoteEditor"));
import { NoteConnectionsPanel } from "./NoteConnections";
import { relativeDate } from "./NoteList";

export const NoteReader = memo(function NoteReader({
  linkTargets,
  allNotes,
  pinned,
  onTogglePin,
}: {
  linkTargets: Map<string, string>;
  allNotes: VaultNote[];
  pinned: string[];
  onTogglePin: (path: string) => void;
}) {
  const selectedNotePath = useAppUi((s) => s.selectedNotePath);
  const { setSelectedNotePath } = appUi;
  const { data: note, isLoading, error } = useVaultNote(selectedNotePath);
  // Keyed by path, so opening another note always comes back to reading.
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const editing = !!note && editingPath === note.path;
  // Recorded once the note has loaded, so a moved or deleted path never lands in the palette's recents.
  const notePath = note?.path;
  const noteTitle = note?.title;
  useEffect(() => {
    if (notePath && noteTitle) recordRecent({ kind: "note", id: notePath, title: noteTitle });
  }, [notePath, noteTitle]);
  useOpened(notePath && noteTitle ? { kind: "note", id: notePath, title: noteTitle } : null);
  const content = note?.content;
  const body = useMemo(
    () => (content === undefined ? "" : resolveWikilinks(content, linkTargets)),
    [content, linkTargets],
  );

  if (!selectedNotePath) {
    return (
      <div className="glass-card p-10 flex flex-col items-center justify-center text-center h-full min-h-[320px]">
        <FileText className="w-8 h-8 text-muted-foreground/30 mb-3" />
        <p className="text-sm text-muted-foreground">Select a note to read it here.</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="glass-card p-6 space-y-3 min-h-[320px]">
        <Skeleton className="w-1/2 h-6" />
        <Skeleton className="w-1/3 h-3" />
        <div className="space-y-2 pt-4">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="w-full h-3" />
          ))}
        </div>
      </div>
    );
  }

  if (vaultErrorCode(error) === "not_found") {
    return (
      <div className="glass-card p-10 flex flex-col items-center justify-center text-center h-full min-h-[320px]">
        <FileX className="w-8 h-8 text-muted-foreground/40 mb-3" />
        <p className="text-sm font-medium">This note is gone</p>
        <p className="text-xs text-muted-foreground mt-1">
          <code>{selectedNotePath}</code> was deleted or moved.
        </p>
        <Button size="sm" variant="outline" className="mt-4" onClick={() => setSelectedNotePath(null)}>
          Close note
        </Button>
      </div>
    );
  }

  if (error || !note) {
    return (
      <div className="glass-card p-6 min-h-[320px]">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-destructive">Could not open this note</p>
            <p className="text-xs text-muted-foreground mt-1">
              {error?.message ?? "Unknown error"}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const extras = Object.entries(note.frontmatter);

  return (
    <m.div
      key={note.path}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="glass-card p-6 min-h-[320px]"
    >
      <div className="flex items-start gap-3 mb-2">
        <p className="text-xs text-muted-foreground uppercase tracking-widest min-w-0 break-all flex-1">
          {note.path}
        </p>
        <IconButton
          icon={pinned.includes(note.path) ? PinOff : Pin}
          label={pinned.includes(note.path) ? "Unpin" : "Pin"}
          onClick={() => onTogglePin(note.path)}
          aria-pressed={pinned.includes(note.path)}
        />
        {!editing && (
          <IconButton icon={Pencil} label="Edit" onClick={() => setEditingPath(note.path)} />
        )}
      </div>
      <h2 className="text-2xl font-bold tracking-tight">{note.title}</h2>

      {editing ? (
        <div className="mt-4">
          <Suspense fallback={<p className="text-sm text-muted-foreground py-10 text-center">Opening editor…</p>}>
            <NoteEditor path={note.path} onDone={() => setEditingPath(null)} />
          </Suspense>
        </div>
      ) : (
        <>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          {note.tags.map((tag) => (
            <span
              key={tag}
              className="obsidian-tag px-2 py-0.5 rounded-full text-[11px]"
            >
              {tag}
            </span>
          ))}
          {note.status && (
            <span
              className="px-2 py-0.5 rounded-full text-[11px]"
              style={{ background: "hsl(var(--good) / 0.12)", color: "hsl(var(--good-300, 160 84% 55%))" }}
            >
              {note.status}
            </span>
          )}
          <span className="text-xs text-muted-foreground">{relativeDate(note)}</span>
        </div>

        {extras.length > 0 && (
          <div className="flex flex-wrap gap-x-6 gap-y-1 mt-4 p-3 rounded-lg bg-background/30">
            {extras.map(([key, value]) => (
              <div key={key} className="text-xs min-w-0">
                <span className="text-muted-foreground uppercase tracking-wider">{key}</span>{" "}
                <span className="text-foreground/80 break-all">{String(value)}</span>
              </div>
            ))}
          </div>
        )}

        <div
          className="prose prose-invert prose-sm max-w-none mt-6 prose-headings:tracking-tight prose-a:text-primary"
          onClick={(e) => {
            // Wikilinks render as #vault/<path> anchors — keep them in-app.
            const anchor = (e.target as HTMLElement).closest("a");
            const href = anchor?.getAttribute("href");
            if (href?.startsWith("#vault/")) {
              e.preventDefault();
              setSelectedNotePath(decodeURIComponent(href.slice("#vault/".length)));
            }
          }}
        >
          <Markdown>{body}</Markdown>
        </div>

        <NoteConnectionsPanel
          note={note}
          allNotes={allNotes}
          linkTargets={linkTargets}
          onOpen={setSelectedNotePath}
        />
        </>
      )}
    </m.div>
  );
});
