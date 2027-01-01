import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { EyeOff, SlidersHorizontal } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useAppActivity } from "@/lib/appActivity";
import {
  arrange,
  cardLayouts,
  COLS,
  GAP_PX,
  moveCard,
  narrow,
  readingOrder,
  resizeCard,
  rowPx,
  useCardEditing,
  useCardLayout,
  type CardRect,
  type CardValues,
  type Edge,
  type Placed,
} from "@/lib/cardLayout";
import { cardScale, lookFor, useLook } from "@/lib/look";
import { cn } from "@/lib/utils";
import { CardContext, cardAccent, cardSettings, cardTitle, type CardDef, type CardProps } from "./card";
import { CardBoundary } from "./CardBoundary";
import { CONTROL } from "./CardFrame";
import { CardMenu } from "./CardMenu";
import { CardSettings } from "./CardSettings";
import { useColumns } from "./useColumns";

const DRAG_THRESHOLD_PX = 6;
const SCROLL_EDGE_PX = 56;
const SCROLL_DELAY_MS = 300;
const SCROLL_PX_PER_MS = 0.45;
const GLIDE: KeyframeAnimationOptions = { duration: 220, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", composite: "add" };

const HANDLES: [Edge, string][] = [
  ["n", "inset-x-3 -top-2 h-4 cursor-ns-resize"],
  ["s", "inset-x-3 -bottom-2 h-4 cursor-ns-resize"],
  ["w", "inset-y-3 -left-2 w-4 cursor-ew-resize"],
  ["e", "inset-y-3 -right-2 w-4 cursor-ew-resize"],
  ["nw", "-left-2 -top-2 h-5 w-5 cursor-nwse-resize"],
  ["se", "-bottom-2 -right-2 h-5 w-5 cursor-nwse-resize"],
  ["ne", "-right-2 -top-2 h-5 w-5 cursor-nesw-resize"],
  ["sw", "-bottom-2 -left-2 h-5 w-5 cursor-nesw-resize"],
];

const CURSORS: Record<Edge, string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize" };

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

interface Drag {
  id: string;
  edge: Edge | null;
  pointerId: number;
  startX: number;
  startY: number;
  gridX: number;
  gridY: number;
  x: number;
  y: number;
  active: boolean;
  raf: number;
  edgeAt: number;
  frameAt: number;
  owed: number;
  unit: number;
  scroller: Element | null;
  start: Placed;
  next: Placed;
}

const sameRect = (a: CardRect, b: CardRect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const cell = ({ x, y, w, h }: CardRect): CSSProperties => ({ gridColumn: `${x + 1} / span ${w}`, gridRow: `${y + 1} / span ${h}` });
const unitOf = (width: number, cols: number) => (width + GAP_PX) / cols;

function swallowClick(released: boolean) {
  const swallow = (click: MouseEvent) => {
    click.stopPropagation();
    click.preventDefault();
  };
  const done = () => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerup", soon, true);
    window.removeEventListener("pointerdown", done, true);
    window.removeEventListener("pointermove", onMove, true);
  };
  const soon = () => setTimeout(done, 0);
  const onMove = (move: PointerEvent) => !move.buttons && done();
  window.addEventListener("click", swallow, true);
  if (released) {
    soon();
    return;
  }
  window.addEventListener("pointerup", soon, true);
  window.addEventListener("pointerdown", done, true);
  window.addEventListener("pointermove", onMove, true);
}

const CardContent = ({ card, ...props }: CardProps & { card: CardDef }) => <>{card.render(props)}</>;

let retries = 0;

const CardBody = memo(function CardBody({ card, w, h, saved }: { card: CardDef; w: number; h: number; saved?: CardValues }) {
  const settings = useMemo(() => cardSettings(card.settings, saved), [card.settings, saved]);
  const title = cardTitle(card.label, saved);
  const [attempt, setAttempt] = useState(0);
  const info = useMemo(() => ({ label: card.label, title, attempt, onOpen: card.onOpen }), [card.label, card.onOpen, title, attempt]);
  return (
    <CardContext.Provider value={info}>
      <CardBoundary onRetry={() => setAttempt(++retries)}>
        <CardContent card={card} w={w} h={h} settings={settings} />
      </CardBoundary>
    </CardContext.Provider>
  );
});

export function CardGrid({ page, cards }: { page: string; cards: readonly CardDef[] }) {
  const layout = useCardLayout(page);
  const editing = useCardEditing(page);
  const cols = useColumns();
  const row = rowPx(cardScale(lookFor(page, useLook())));
  const { still } = useAppActivity();
  const wide = cols === COLS;
  const placed = useMemo(() => arrange(layout, cards), [layout, cards]);
  const [preview, setPreview] = useState<{ id: string; edge: Edge | null; placed: Placed } | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const shown = useMemo(() => (preview ? { ...preview.placed, [preview.id]: placed[preview.id] ?? preview.placed[preview.id] } : narrow(placed, cols)), [preview, placed, cols]);
  const order = useMemo(() => readingOrder(wide ? placed : shown), [wide, placed, shown]);
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const grid = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const dropped = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const last = useRef<{ cols: number; shown: Placed } | null>(null);
  const refocus = useRef<string | null>(null);
  const scrolls = useRef(new Map<Element, [number, number]>());

  useEffect(
    () => () => {
      stop.current?.();
      if (cardLayouts.editing() === page) cardLayouts.setEditing(null);
    },
    [page],
  );

  useLayoutEffect(() => {
    const before = last.current;
    const from = dropped.current;
    last.current = { cols, shown };
    dropped.current = null;
    if (refocus.current) tiles.current.get(refocus.current)?.focus();
    refocus.current = null;
    if (!before || before.cols !== cols || still) return;
    const changed = Object.keys(shown).filter((id) => id === from?.id || (before.shown[id] && !sameRect(before.shown[id], shown[id])));
    if (!changed.length || !grid.current) return;
    const unit = unitOf(grid.current.clientWidth, cols);
    const step = row + GAP_PX;
    for (const id of changed) {
      const now = shown[id];
      const old = before.shown[id] ?? now;
      const dx = (old.x + old.w / 2 - now.x - now.w / 2) * unit + (id === from?.id ? from.dx : 0);
      const dy = (old.y + old.h / 2 - now.y - now.h / 2) * step + (id === from?.id ? from.dy : 0);
      const sx = (old.w * unit - GAP_PX) / (now.w * unit - GAP_PX);
      const sy = (old.h * step - GAP_PX) / (now.h * step - GAP_PX);
      const scaled = sx !== 1 || sy !== 1;
      if (dx || dy || scaled)
        tiles.current.get(id)?.animate?.([{ transform: `translate(${dx}px, ${dy}px)${scaled ? ` scale(${sx}, ${sy})` : ""}` }, { transform: `translate(0, 0)${scaled ? " scale(1, 1)" : ""}` }], GLIDE);
    }
  }, [shown, cols, still]);

  useLayoutEffect(() => {
    for (const [el, [top, left]] of scrolls.current) {
      if (!el.isConnected) scrolls.current.delete(el);
      else if (!el.scrollTop && !el.scrollLeft) {
        if (top) el.scrollTop = top;
        if (left) el.scrollLeft = left;
      }
    }
  }, [order]);

  const begin = (id: string, e: ReactPointerEvent<HTMLDivElement>) => {
    if (!wide || e.button !== 0 || !e.isPrimary || drag.current || !grid.current) return;
    const target = e.target as Element;
    if (!e.currentTarget.contains(target)) return;
    const edge = (target.closest("[data-resize]")?.getAttribute("data-resize") ?? null) as Edge | null;
    const control = edge ? null : target.closest(CONTROL);
    if (control && !control.hasAttribute("data-card-link")) return;

    const box = grid.current.getBoundingClientRect();
    const min = byId.get(id)?.minSize;
    const d: Drag = {
      id,
      edge,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      gridX: e.clientX - box.left,
      gridY: e.clientY - box.top,
      x: e.clientX,
      y: e.clientY,
      active: false,
      raf: 0,
      edgeAt: 0,
      frameAt: 0,
      owed: 0,
      unit: unitOf(box.width, cols),
      scroller: grid.current.closest("main") ?? document.scrollingElement,
      start: placed,
      next: placed,
    };
    drag.current = d;

    const offset = () => {
      const now = grid.current!.getBoundingClientRect();
      return { dx: d.x - now.left - d.gridX, dy: d.y - now.top - d.gridY };
    };

    const autoScroll = (now: number) => {
      const view = d.scroller?.getBoundingClientRect();
      if (!d.scroller || !view?.height) return;
      const top = Math.max(view.top, 0) + SCROLL_EDGE_PX;
      const bottom = Math.min(view.bottom, window.innerHeight);
      const past = d.y < top ? d.y - top : Math.max(0, d.y - bottom + SCROLL_EDGE_PX);
      if (!past) {
        d.edgeAt = 0;
        d.owed = 0;
        return;
      }
      if (!d.edgeAt) d.edgeAt = d.frameAt = now;
      const since = Math.min(now - d.frameAt, 50);
      d.frameAt = now;
      if (now - d.edgeAt >= SCROLL_DELAY_MS) {
        const depth = Math.max(-1, Math.min(1, past / SCROLL_EDGE_PX));
        d.owed += depth * Math.abs(depth) * SCROLL_PX_PER_MS * since;
      }
      const room = Math.max(0, grid.current!.getBoundingClientRect().bottom + SCROLL_EDGE_PX - bottom);
      const step = Math.min(Math.trunc(d.owed), Math.ceil(room));
      d.owed -= Math.trunc(d.owed);
      const before = d.scroller.scrollTop;
      if (step) d.scroller.scrollTop = before + step;
      if (past > 0 ? room > 0 : before > 0) schedule();
    };

    const frame = (now?: number) => {
      d.raf = 0;
      if (drag.current !== d || !d.active || !grid.current) return;
      const { dx, dy } = offset();
      if (!d.edge) {
        const tile = tiles.current.get(id);
        if (tile) tile.style.transform = `translate(${dx}px, ${dy}px) scale(1.02)`;
      }
      const right = Math.round(dx / d.unit);
      const down = Math.round(dy / (row + GAP_PX));
      const from = d.start[id];
      const next = d.edge ? resizeCard(d.start, id, d.edge, right, down, min) : moveCard(d.start, id, from.x + right, from.y + down);
      if (!sameRect(next[id], d.next[id])) {
        d.next = next;
        setPreview({ id, edge: d.edge, placed: next });
      }
      if (now !== undefined) autoScroll(now);
    };
    const schedule = () => {
      d.raf ||= requestAnimationFrame(frame);
    };

    const end = (commit: boolean, released = commit) => {
      if (commit) frame();
      cancelAnimationFrame(d.raf);
      drag.current = null;
      stop.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onCancel);
      window.removeEventListener("contextmenu", onMenu, true);
      window.removeEventListener("scroll", schedule, true);
      document.body.classList.remove("home-dragging", "card-resizing");
      document.body.style.cursor = "";
      if (!d.active) return;
      const tile = tiles.current.get(id);
      if (tile && !d.edge && grid.current) {
        dropped.current = { id, ...offset() };
        tile.style.transform = "";
      }
      setPreview(null);
      swallowClick(released);
      if (commit) cardLayouts.place(page, d.next);
    };

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== d.pointerId) return;
      if (!(move.buttons & 1)) return end(false, true);
      d.x = move.clientX;
      d.y = move.clientY;
      if (!d.active) {
        if (Math.hypot(d.x - d.startX, d.y - d.startY) < DRAG_THRESHOLD_PX) return;
        d.active = true;
        window.getSelection()?.removeAllRanges();
        document.body.classList.add(d.edge ? "card-resizing" : "home-dragging");
        if (d.edge) document.body.style.cursor = CURSORS[d.edge];
        setPreview({ id, edge: d.edge, placed: d.start });
      }
      move.preventDefault();
      schedule();
    };
    const onUp = (up: PointerEvent) => up.pointerId === d.pointerId && end(true);
    const onCancel = () => end(false);
    const onKey = (key: globalThis.KeyboardEvent) => key.key === "Escape" && end(false);
    const onMenu = (menu: MouseEvent) => {
      if (!d.active) return end(false);
      menu.preventDefault();
      menu.stopPropagation();
    };
    stop.current = onCancel;
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onCancel);
    window.addEventListener("contextmenu", onMenu, true);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
  };

  const onKeyDown = (id: string, e: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROWS[e.key];
    if (!editing || !wide || !step || e.target !== e.currentTarget || drag.current) return;
    e.preventDefault();
    const [dx, dy] = step;
    const { x, y } = placed[id];
    refocus.current = id;
    cardLayouts.place(page, e.shiftKey ? resizeCard(placed, id, "se", dx, dy, byId.get(id)?.minSize) : moveCard(placed, id, x + dx, y + dy));
  };

  const ghost = preview?.placed[preview.id];

  return (
    <div ref={grid} onScrollCapture={(e) => scrolls.current.set(e.target as Element, [(e.target as Element).scrollTop, (e.target as Element).scrollLeft])} className="relative grid" style={{ gap: GAP_PX, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: row }}>
      {ghost && (
        <div aria-hidden className={cn("pointer-events-none flex items-end justify-end rounded-xl border-2 border-primary/60 bg-primary/10 p-3 text-xs font-medium tabular-nums text-primary", preview.edge ? "z-40" : "border-dashed")} style={cell(ghost)} data-card-ghost>
          {ghost.w} × {ghost.h}
        </div>
      )}
      {order.map((id) => {
        const card = byId.get(id);
        const rect = shown[id];
        if (!card || !rect) return null;
        return (
          <CardTile
            key={id}
            page={page}
            card={card}
            rect={rect}
            saved={layout.settings[id]}
            editing={editing}
            wide={wide}
            dragging={preview?.id === id}
            tiles={tiles.current}
            settingsOpen={settingsFor === id}
            onSettings={setSettingsFor}
            onHide={() => cardLayouts.hide(page, id, placed)}
            onPointerDown={(e) => begin(id, e)}
            onKeyDown={(e) => onKeyDown(id, e)}
          />
        );
      })}
    </div>
  );
}

function CardTile({
  page,
  card,
  rect,
  saved,
  editing,
  wide,
  dragging,
  tiles,
  settingsOpen,
  onSettings,
  onHide,
  onPointerDown,
  onKeyDown,
}: {
  page: string;
  card: CardDef;
  rect: CardRect;
  saved?: CardValues;
  editing: boolean;
  wide: boolean;
  dragging: boolean;
  tiles: Map<string, HTMLDivElement>;
  settingsOpen: boolean;
  onSettings: (id: string | null) => void;
  onHide: () => void;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const { id, label } = card;
  const tile = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const accent = cardAccent(saved);
  const setTile = useCallback(
    (el: HTMLDivElement | null) => {
      tile.current = el;
      if (el) tiles.set(id, el);
      else tiles.delete(id);
    },
    [id, tiles],
  );

  useEffect(() => {
    if (body.current) body.current.inert = editing;
  }, [editing]);

  return (
    <>
      <CardMenu page={page} card={card} editing={editing} onSettings={() => onSettings(id)} onHide={onHide} onEdit={() => cardLayouts.setEditing(editing ? null : page)}>
        <div
          ref={setTile}
          data-card={id}
          role="group"
          aria-label={editing ? `${label}, column ${rect.x + 1}, row ${rect.y + 1}, ${rect.w} by ${rect.h}.${wide ? " Arrow keys move it, Shift and arrow keys resize it." : ""}` : label}
          tabIndex={editing && wide ? 0 : undefined}
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
          className={cn(
            "relative min-h-0 min-w-0 rounded-xl",
            editing && "outline-dashed outline-1 outline-offset-2 outline-primary/40 hover:outline-primary/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
            editing && wide && "cursor-grab",
            dragging && "z-30",
          )}
          style={{ ...cell(rect), ...(accent ? ({ "--primary": accent.hsl } as CSSProperties) : null) }}
        >
          <div ref={body} className="h-full" onContextMenu={(e) => !e.currentTarget.contains(e.target as Node) && e.stopPropagation()}>
            <CardBody card={card} w={rect.w} h={rect.h} saved={saved} />
          </div>
          {editing && (
            <>
              {wide && HANDLES.map(([edge, place]) => <span key={edge} aria-hidden data-resize={edge} className={cn("absolute z-20 touch-none", place)} />)}
              <div data-no-drag className="absolute right-3 top-3 z-20 flex gap-1 rounded-lg border border-border bg-popover p-1 shadow-lg">
                <IconButton icon={SlidersHorizontal} variant="ghost" label={`${label} settings`} onClick={() => onSettings(id)} />
                <IconButton icon={EyeOff} variant="ghost" label={`Hide ${label}`} onClick={onHide} />
              </div>
            </>
          )}
        </div>
      </CardMenu>
      <Popover open={settingsOpen} onOpenChange={(open) => onSettings(open ? id : null)}>
        <PopoverAnchor virtualRef={tile as React.RefObject<HTMLDivElement>} />
        <PopoverContent side="right" align="start" collisionPadding={16} aria-label={`${label} settings`} className="max-h-[--radix-popover-content-available-height] overflow-y-auto rounded-xl scrollbar-thin">
          <CardSettings page={page} card={card} size={rect} />
        </PopoverContent>
      </Popover>
    </>
  );
}
