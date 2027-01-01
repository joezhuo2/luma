import { useCallback, useMemo, useRef, useState } from "react";
import { NotebookPen, Search, Sparkles, Tag as TagIcon } from "lucide-react";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { readRecents } from "@/lib/items/recents";
import { readPinned, togglePinned, writePinned } from "@/lib/obsidian/pinnedNotes";
import { useSemanticSearch } from "@/lib/obsidian/semantic";
import { useVaultNotes } from "@/hooks/useVault";
import { useShortcut } from "@/hooks/useShortcut";
import { useDebouncedValue } from "@/lib/utils";
import { buildLinkTargets } from "@/lib/obsidian/wikilinks";
import { plural } from "@/lib/values";
import { NoteList } from "./NoteList";
import { NoteReader } from "./NoteReader";
import { TagCloud } from "./TagCloud";
import { VaultUnavailable } from "./VaultUnavailable";

/** A limit no vault reaches, for queries that want every note. */
const ALL_NOTES = 1_000_000;

function QuickNotes({ label, items, onSelect }: { label: string; items: { path: string; title: string }[]; onSelect: (path: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="shrink-0">
      <p className="mb-1 text-[11px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-1">
        {items.map((item) => (
          <button key={item.path} data-private onClick={() => onSelect(item.path)} className="obsidian-tag max-w-full truncate rounded-full px-2 py-0.5 text-[11px]">
            {item.title}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ArchivePage() {
  const selectedNotePath = useAppUi((s) => s.selectedNotePath);
  const { setSelectedNotePath, setShowQuickAdd, setQuickAddDraft } = appUi;
  const [search, setSearch] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search, 250);

  const [semantic, setSemantic] = useState(false);
  const { data, isLoading, error } = useVaultNotes({
    q: semantic ? undefined : debouncedSearch.trim() || undefined,
    tag: activeTag ?? undefined,
  });

  const listed = useMemo(() => data?.notes ?? [], [data]);

  // Wikilinks resolve against the whole vault, not only the filtered list. On
  // desktop this reads the same cached listing; on the web it is one request.
  const { data: everything } = useVaultNotes({ limit: ALL_NOTES });
  const allNotes = everything?.notes ?? listed;
  const linkTargets = useMemo(() => buildLinkTargets(allNotes), [allNotes]);
  const meaning = useSemanticSearch(semantic, debouncedSearch, allNotes);
  const notes = useMemo(() => {
    if (!meaning.hits) return listed;
    const byPath = new Map(allNotes.map((n) => [n.path, n]));
    const tag = activeTag?.toLowerCase();
    return meaning.hits.flatMap(({ path }) => {
      const note = byPath.get(path);
      return note && (!tag || note.tags.some((t) => t.toLowerCase() === tag)) ? [note] : [];
    });
  }, [meaning.hits, listed, allNotes, activeTag]);
  const total = meaning.hits ? notes.length : (data?.total ?? 0);

  const [pinned, setPinned] = useState(readPinned);
  const togglePin = useCallback((path: string) => {
    setPinned((list) => {
      const next = togglePinned(list, path);
      writePinned(next);
      return next;
    });
  }, []);
  const quick = useMemo(() => {
    const titles = new Map(allNotes.map((n) => [n.path, n.title]));
    const known = (paths: string[]) => paths.flatMap((path) => (titles.has(path) ? [{ path, title: titles.get(path)! }] : []));
    const recent = readRecents().flatMap((r) => (r.kind === "note" && r.id !== selectedNotePath && !pinned.includes(r.id) ? [r.id] : []));
    return { pinned: known(pinned), recent: known(recent).slice(0, 5) };
  }, [allNotes, pinned, selectedNotePath]);

  const toggleTag = useCallback(
    (tag: string | null) => setActiveTag((current) => (tag === null || current === tag ? null : tag)),
    [],
  );

  const openQuickAdd = () => {
    setQuickAddDraft("");
    setShowQuickAdd(true);
  };

  useShortcut("archive.newNote", openQuickAdd);

  const searchRef = useRef<HTMLInputElement>(null);
  useShortcut("archive.search", () => searchRef.current?.select());

  const header = (
    <div className="flex items-center justify-between gap-4 mb-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          <span className="text-foreground">The Archive</span>
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">Your Obsidian vault</p>
      </div>
      <HeaderActions
        section="archive"
        actions={[{ id: "quick-add", icon: NotebookPen, label: "Quick Add", primary: true, onSelect: openQuickAdd }]}
      />
    </div>
  );

  if (error) {
    return (
      <div>
        {header}
        <VaultUnavailable error={error} />
      </div>
    );
  }

  return (
    <div>
      {header}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] gap-4">
        {/* ── Left rail: search, tags, note list ── */}
        {/* The search bar is hidden on this tab (see Index), so the rail takes its space. */}
        <div className="glass-card p-4 flex flex-col gap-3 h-[70vh] lg:h-[calc(100vh-8.5rem)]">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-background/30">
            <Search className="w-4 h-4 text-muted-foreground/50 shrink-0" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search the vault…"
              className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground/40"
            />
            <IconButton
              icon={Sparkles}
              label="Search by meaning"
              hint="With a model that runs on this device"
              variant="ghost"
              small
              aria-pressed={semantic}
              onClick={() => setSemantic((on) => !on)}
            />
          </div>
          {meaning.state.status === "indexing" && (
            <p role="status" className="shrink-0 text-xs text-muted-foreground">
              {meaning.state.total > 0 ? `Reading your notes: ${meaning.state.done} of ${meaning.state.total}` : "Loading the search model (about 23 MB the first time)…"}
            </p>
          )}
          {meaning.state.status === "error" && (
            <p role="alert" className="shrink-0 text-xs text-destructive">
              Search by meaning is unavailable: {meaning.state.message}
            </p>
          )}

          <QuickNotes label="Pinned" items={quick.pinned} onSelect={setSelectedNotePath} />
          <QuickNotes label="Recent" items={quick.recent} onSelect={setSelectedNotePath} />

          {/* Top half: tags, scrolls on its own so a big tag cloud never buries the list. */}
          {(data?.allTags.length ?? 0) > 0 && (
            <div className="flex-1 basis-0 min-h-0 overflow-y-auto scrollbar-thin -mx-1 px-1">
              <TagCloud tags={data!.allTags} activeTag={activeTag} onToggle={toggleTag} />
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground pt-1 border-t border-white/5 shrink-0">
            <TagIcon className="w-3 h-3" />
            {isLoading ? "Loading…" : plural(total, "note")}
          </div>

          {/* Bottom half: filtered notes. */}
          {isLoading || notes.length === 0 ? (
            <div className="flex-1 basis-0 min-h-0 overflow-y-auto scrollbar-thin space-y-1 -mx-1 px-1">
              {isLoading ? (
                [...Array(6)].map((_, i) => (
                  <div key={i} className="px-3 py-2.5 space-y-1.5">
                    <Skeleton className="w-2/3 h-4" />
                    <Skeleton className="w-1/2 h-3" />
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground px-3 py-6 text-center">
                  No notes match.
                </p>
              )}
            </div>
          ) : (
            <NoteList notes={notes} selectedPath={selectedNotePath} onSelect={setSelectedNotePath} />
          )}
        </div>

        {/* ── Right pane: reader ── */}
        <NoteReader linkTargets={linkTargets} allNotes={allNotes} pinned={pinned} onTogglePin={togglePin} />
      </div>
    </div>
  );
}
