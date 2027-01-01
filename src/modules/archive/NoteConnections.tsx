import { useMemo, useState } from "react";
import { Link2 } from "lucide-react";
import { type VaultNote } from "@/hooks/useVault";
import { RelatedList } from "@/components/links/Related";
import { noteConnections, relatedByCategory, type RelatedNote } from "@/lib/obsidian/wikilinks";

function ConnectionGroup({
  label,
  notes,
  onOpen,
}: {
  label: string;
  notes: VaultNote[];
  onOpen: (path: string) => void;
}) {
  if (notes.length === 0) return null;
  return (
    <div>
      <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1.5">
        {label} <span className="text-muted-foreground">{notes.length}</span>
      </p>
      <ul className="space-y-1">
        {notes.map((n) => (
          <li key={n.path}>
            <button
              onClick={() => onOpen(n.path)}
              title={n.path}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 transition-colors"
            >
              <span data-private className="block text-sm truncate">{n.title}</span>
              <span data-private className="block text-[11px] text-muted-foreground truncate">{n.path}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Category matches shown before "Show all", so a tag on hundreds of notes stays short. */
const RELATED_PREVIEW = 12;

/** Other notes sharing a tag or category with this one, with what they share. */
function RelatedGroup({
  notePath,
  related,
  onOpen,
}: {
  notePath: string;
  related: RelatedNote<VaultNote>[];
  onOpen: (path: string) => void;
}) {
  // Keyed by path, so opening another note collapses the list again.
  const [expandedPath, setExpandedPath] = useState<string | null>(null);
  if (related.length === 0) return null;
  const expanded = expandedPath === notePath;
  const shown = expanded ? related : related.slice(0, RELATED_PREVIEW);

  return (
    <div className="mt-4">
      <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1.5">
        Shares a category <span className="text-muted-foreground">{related.length}</span>
      </p>
      <ul className="grid gap-1 sm:grid-cols-2">
        {shown.map(({ note: n, shared }) => (
          <li key={n.path}>
            <button
              onClick={() => onOpen(n.path)}
              title={n.path}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 transition-colors"
            >
              <span data-private className="block text-sm truncate">{n.title}</span>
              <span className="block text-[11px] text-muted-foreground truncate">{shared.join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
      {related.length > RELATED_PREVIEW && (
        <button
          onClick={() => setExpandedPath(expanded ? null : notePath)}
          className="mt-1.5 px-2.5 py-1 rounded-lg text-xs text-muted-foreground hover:bg-white/5 transition-colors"
        >
          {expanded ? "Show fewer" : `Show all ${related.length}`}
        </button>
      )}
    </div>
  );
}

/**
 * Notes this one links to, notes linking back to it, and notes sharing a
 * category. Clicking one opens it.
 */
export function NoteConnectionsPanel({
  note,
  allNotes,
  linkTargets,
  onOpen,
}: {
  note: VaultNote;
  allNotes: VaultNote[];
  linkTargets: Map<string, string>;
  onOpen: (path: string) => void;
}) {
  const { outgoing, backlinks } = useMemo(
    () => noteConnections(note.path, note.links ?? [], allNotes, linkTargets),
    [note, allNotes, linkTargets],
  );
  const related = useMemo(() => relatedByCategory(note, allNotes), [note, allNotes]);

  return (
    <section className="mt-8 pt-4 border-t border-white/10" aria-label="Connections">
      <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted-foreground mb-3">
        <Link2 className="w-3.5 h-3.5" />
        Connections
      </h3>
      {outgoing.length === 0 && backlinks.length === 0 && related.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No connected notes yet. Add a [[wikilink]], a tag or a category to connect one.
        </p>
      ) : (
        <>
          {(outgoing.length > 0 || backlinks.length > 0) && (
            <div className="grid gap-4 sm:grid-cols-2">
              <ConnectionGroup label="Links to" notes={outgoing} onOpen={onOpen} />
              <ConnectionGroup label="Linked from" notes={backlinks} onOpen={onOpen} />
            </div>
          )}
          <RelatedGroup notePath={note.path} related={related} onOpen={onOpen} />
        </>
      )}
      <RelatedList item={{ kind: "note", id: note.path, title: note.title }} />
    </section>
  );
}
