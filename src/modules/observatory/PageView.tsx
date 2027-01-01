import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { X } from "lucide-react";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { dragRect, edgeCursor, edgesAt, turnRect, type Mark, type Rect } from "./marks";
import { ocrPage } from "./resources/ocr";
import { renderPage } from "./resources/pdf";
import { UNCLEAR_BELOW } from "./resources/types";

const NO_OBSERVER = typeof IntersectionObserver === "undefined";

const SHAPE_CLASS = {
  highlight: "rounded-sm bg-amber-400/40",
  box: "rounded-sm border-[3px] border-rose-600 ring-1 ring-white/80",
  circle: "rounded-[50%] border-[3px] border-rose-600 ring-1 ring-white/80",
  underline: "border-b-[3px] border-rose-600",
  pin: "-left-2 -top-2 h-4 w-4 rounded-full border-2 border-white bg-rose-600",
} as const;

const NUDGE = 0.005;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] };

function MarkView({ mark, onDelete, onMove }: { mark: Mark; onDelete: (id: string) => void; onMove: (id: string, to: Rect) => void }) {
  const pin = mark.shape === "pin";
  const [drag, setDrag] = useState<Rect | null>(null);
  const at = drag ?? mark;
  const edges = (e: ReactMouseEvent<HTMLElement>) => (pin ? {} : edgesAt(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY));
  const startDrag = (e: ReactMouseEvent<HTMLElement>) => {
    const page = e.currentTarget.closest("[data-mark]")?.parentElement?.getBoundingClientRect();
    e.stopPropagation();
    if (e.button !== 0 || !page?.width || !page.height) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    const grabbed = edges(e);
    const from = { x: mark.x, y: mark.y, w: mark.w, h: mark.h };
    const { clientX, clientY } = e;
    let to: Rect | null = null;
    const move = (ev: MouseEvent) => {
      to = dragRect(from, grabbed, (ev.clientX - clientX) / page.width, (ev.clientY - clientY) / page.height);
      setDrag(to);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setDrag(null);
      if (to) onMove(mark.id, to);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  const nudge = (e: ReactKeyboardEvent) => {
    const by = ARROWS[e.key];
    if (!by || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    onMove(mark.id, dragRect(mark, e.shiftKey && !pin ? { r: by[0] !== 0, b: by[1] !== 0 } : {}, ...by));
  };
  const pct = (v: number) => `${+(v * 100).toFixed(3)}%`;
  return (
    <div
      data-mark={mark.shape}
      className="group absolute"
      style={{ left: pct(at.x), top: pct(at.y), ...(pin ? {} : { width: pct(at.w), height: pct(at.h) }) }}
    >
      <GlassTip label={mark.note}>
        <button
          type="button"
          aria-label={mark.note}
          onMouseDown={startDrag}
          onMouseMove={(e) => {
            if (!drag) e.currentTarget.style.cursor = edgeCursor(edges(e));
          }}
          onKeyDown={nudge}
          className={`pointer-events-auto absolute cursor-move focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${pin ? "" : "inset-0"} ${SHAPE_CLASS[mark.shape]}`}
        />
      </GlassTip>
      <IconButton
        icon={X}
        label={`Delete mark: ${mark.note}`}
        small
        danger
        className="pointer-events-auto absolute -right-3 -top-3 bg-background opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => onDelete(mark.id)}
      />
    </div>
  );
}

export const PageView = memo(function PageView({ doc, n, scanned, scale, turns, ratio, onRatio, marks, onDeleteMark, onMoveMark }: { doc: PDFDocumentProxy; n: number; scanned: boolean; scale: number; turns: number; ratio: number; onRatio: (r: number) => void; marks: Mark[]; onDeleteMark: (id: string) => void; onMoveMark: (id: string, to: Rect) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(NO_OBSERVER);
  const [own, setOwn] = useState<{ ratio: number; turns: number } | null>(null);
  const [ocr, setOcr] = useState<{ text: string; confidence: number } | null>(null);
  const ocrStarted = useRef(false);
  const drawn = useRef("");
  const drawKey = `${scale}/${turns}`;
  const moveMark = useCallback((id: string, to: Rect) => onMoveMark(id, turnRect(to, -turns)), [onMoveMark, turns]);

  useEffect(() => {
    if (NO_OBSERVER || !ref.current) return;
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { rootMargin: "600px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (near) return;
    ref.current?.querySelector("[data-canvas]")?.replaceChildren();
    drawn.current = "";
  }, [near]);

  useEffect(() => {
    if (!near || drawn.current === drawKey) return;
    let live = true;
    renderPage(doc, n, scale, (4 - turns) * 90).then(
      async (canvas) => {
        if (!live || !ref.current) return;
        drawn.current = drawKey;
        canvas.style.width = "100%";
        canvas.style.height = "auto";
        ref.current.querySelector("[data-canvas]")?.replaceChildren(canvas);
        if (canvas.width > 0) {
          setOwn({ ratio: canvas.height / canvas.width, turns });
          if (!turns) onRatio(canvas.height / canvas.width);
        }
        if (!scanned || ocrStarted.current || turns) return;
        ocrStarted.current = true;
        const r = await ocrPage(canvas);
        if (live) setOcr({ text: r.text.trim(), confidence: r.confidence });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [near, doc, n, scanned, scale, turns, drawKey, onRatio]);

  return (
    <div ref={ref} data-page={n} className="space-y-2">
      <div className="relative">
        <div data-canvas className="rounded-md bg-white/90 overflow-hidden" style={{ aspectRatio: `1 / ${own?.turns === turns ? own.ratio : turns % 2 ? 1 / ratio : ratio}` }} role="img" aria-label={`Page ${n}`} />
        {marks.length > 0 && (
          <div className="pointer-events-none absolute inset-0">
            {marks.map((mark) => (
              <MarkView key={mark.id} mark={turns ? { ...mark, ...turnRect(mark, turns) } : mark} onDelete={onDeleteMark} onMove={moveMark} />
            ))}
          </div>
        )}
      </div>
      {scanned && (
        <div data-ocr className="glass-card p-3 text-sm space-y-1">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            OCR text, page {n}
            {(!ocr || ocr.confidence < UNCLEAR_BELOW) && (
              <span className="rounded-full border border-amber-300/60 px-2 text-[11px] uppercase tracking-wide text-amber-300">Unclear</span>
            )}
          </p>
          <p className="whitespace-pre-wrap text-muted-foreground">{ocr ? ocr.text || "No text recognised." : "Reading…"}</p>
        </div>
      )}
    </div>
  );
});
