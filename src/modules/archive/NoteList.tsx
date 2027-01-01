import { memo, useEffect, useMemo, useRef, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { m } from "framer-motion";
import { formatDistanceToNow } from "date-fns";
import { type VaultNote } from "@/hooks/useVault";

export function relativeDate(note: VaultNote): string {
  const ms = note.date ? Date.parse(note.date) : note.mtime;
  if (!ms || Number.isNaN(ms)) return "";
  return formatDistanceToNow(new Date(ms), { addSuffix: true });
}

const NoteRow = memo(function NoteRow({
  note,
  date,
  active,
  onSelect,
}: {
  note: VaultNote;
  /** Relative date, computed once per list rather than on every row render. */
  date: string;
  active: boolean;
  onSelect: (path: string) => void;
}) {
  return (
    <button
      onClick={() => onSelect(note.path)}
      data-active={active || undefined}
      className="obsidian-note w-full text-left px-3 py-2.5 rounded-lg transition-colors border"
    >
      <p data-private={!active || undefined} className="text-sm font-medium truncate">{note.title}</p>
      <p className="text-xs text-muted-foreground truncate mt-0.5">
        {note.tags.length > 0 ? note.tags.join(" · ") : "untagged"} — {date}
      </p>
      {note.matchContext && (
        <p data-private={!active || undefined} className="text-[11px] text-muted-foreground mt-1 line-clamp-2">
          {note.matchContext}
        </p>
      )}
    </button>
  );
});

/**
 * Past this many notes the list is virtualised: only the rows in view (plus a
 * few either side) are mounted, so a vault of thousands scrolls like one of
 * dozens. Smaller lists stagger in when the list first mounts; rows a search
 * or tag filter brings in later just appear.
 */
const VIRTUALIZE_AFTER = 80;

/** Pixels per line for wheel events reported in lines (DOM_DELTA_LINE). */
const WHEEL_LINE_PX = 16;

/**
 * Scroll a panel by the mouse wheel ourselves. In the desktop app (WebView2)
 * a notched wheel over a hovered note row left the list where it was, while
 * the same wheel over the gaps between rows scrolled it. Handling the wheel
 * on the scroller works wherever the cursor rests inside it. When the panel
 * is already at its end in that direction the event is left alone.
 */
function useWheelScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Pinch-zoom and sideways scrolling keep their native behaviour.
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const delta =
        e.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? e.deltaY * WHEEL_LINE_PX
          : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? e.deltaY * el.clientHeight
            : e.deltaY;
      const max = el.scrollHeight - el.clientHeight;
      if ((delta < 0 && el.scrollTop <= 0) || (delta > 0 && el.scrollTop >= max - 1)) return;
      e.preventDefault();
      el.scrollTop = Math.min(max, Math.max(0, el.scrollTop + delta));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref]);
}

export const NoteList = memo(function NoteList({
  notes,
  selectedPath,
  onSelect,
}: {
  notes: VaultNote[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useWheelScroll(scrollRef);
  const virtual = notes.length > VIRTUALIZE_AFTER;
  const dates = useMemo(() => notes.map(relativeDate), [notes]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
  }, []);
  const stagger = !mounted.current;
  const virtualizer = useVirtualizer({
    count: virtual ? notes.length : 0,
    getScrollElement: () => scrollRef.current,
    // A row without a match snippet; rows with one are measured as they mount.
    estimateSize: () => 62,
    overscan: 8,
    getItemKey: (i) => notes[i].path,
  });

  return (
    <div ref={scrollRef} className="flex-1 basis-0 min-h-0 overflow-y-auto scrollbar-thin -mx-1 px-1">
      {virtual ? (
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const note = notes[item.index];
            return (
              <div
                key={item.key}
                data-index={item.index}
                ref={virtualizer.measureElement}
                className="absolute left-0 top-0 w-full pb-1"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <NoteRow
                  note={note}
                  date={dates[item.index]}
                  active={selectedPath === note.path}
                  onSelect={onSelect}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-1">
          {notes.map((note, i) => (
            <m.div
              key={note.path}
              initial={stagger ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={stagger ? { delay: Math.min(i * 0.03, 0.3) } : undefined}
            >
              <NoteRow
                note={note}
                date={dates[i]}
                active={selectedPath === note.path}
                onSelect={onSelect}
              />
            </m.div>
          ))}
        </div>
      )}
    </div>
  );
});
