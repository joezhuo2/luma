import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { releaseFocus, requestFocus } from "./focus";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { m } from "framer-motion";
import { ArrowLeft, ChevronDown, Eye, EyeOff, FileText, FolderOpen, Maximize2, Minimize2, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { ThemedSelect } from "@/components/ui/field-controls";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useShortcut } from "@/hooks/useShortcut";
import { fetchRawNote } from "@/hooks/useVault";
import { useAppActivity } from "@/lib/app/appActivity";
import { keyLabel } from "@/lib/settings/keymap";
import { isDesktop } from "@/lib/native/platform";
import { parseFrontmatter, readVaultBinary, revealVaultPath } from "@/lib/native/vaultNative";
import type { AskScope, AskTurn } from "./aiAsk";
import { canvasImage, imageUrl, type AiImage } from "./aiImages";
import { deleteChat, newChatId, pdfChatId, restoreChats, saveChat } from "./chatStore";
import { errorText } from "./errorText";
import { anchorPdfMarks, cleanCapture, dragRect, edgeCursor, edgesAt, loadMarks, mergeMarks, parseMarkBlocks, regionMarks, saveMarks, splitMarks, turnRect, type Capture, type Mark, type Rect } from "./marks";
import type { Topic } from "./model";
import { FindQuestionsButton } from "./FindQuestions";
import { here, type Place, type Spot } from "./places";
import { PoolView } from "./PoolView";
import { ReaderAi } from "./ReaderAi";
import type { Resource } from "./resources/ingest";
import { ocrPage } from "./resources/ocr";
import { detectSections, type Section } from "./resources/chapters";
import { openPdf, readOutline, readPageItems, readPdf, renderPage } from "./resources/pdf";
import { chapterPoolPath } from "./resources/process";
import { UNCLEAR_BELOW } from "./resources/types";
import { readObservatorySettings, useObservatorySettings } from "./settings";

interface BookChapter { number: string; title: string; start: number; end: number }

const chaptersOf = (v: unknown): BookChapter[] =>
  Array.isArray(v)
    ? v.flatMap((c: Record<string, unknown>) =>
        c?.number != null && Number(c.start) > 0 ? [{ number: String(c.number), title: String(c.title ?? ""), start: Number(c.start), end: Number(c.end ?? c.start) }] : [])
    : [];

const NO_OBSERVER = typeof IntersectionObserver === "undefined";

const SHAPE_CLASS = {
  highlight: "rounded-sm bg-amber-400/40",
  box: "rounded-sm border-[3px] border-rose-600 ring-1 ring-white/80",
  circle: "rounded-[50%] border-[3px] border-rose-600 ring-1 ring-white/80",
  underline: "border-b-[3px] border-rose-600",
  pin: "-left-2 -top-2 h-4 w-4 rounded-full border-2 border-white bg-rose-600",
} as const;

const NO_MARKS: Mark[] = [];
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

const PageView = memo(function PageView({ doc, n, scanned, scale, turns, ratio, onRatio, marks, onDeleteMark, onMoveMark }: { doc: PDFDocumentProxy; n: number; scanned: boolean; scale: number; turns: number; ratio: number; onRatio: (r: number) => void; marks: Mark[]; onDeleteMark: (id: string) => void; onMoveMark: (id: string, to: Rect) => void }) {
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

const clampZoom = (z: number) => Math.min(3, Math.max(0.5, z));

interface Box { x0: number; y0: number; x1: number; y1: number }
const boxStyle = (b: Box) => ({ left: Math.min(b.x0, b.x1), top: Math.min(b.y0, b.y1), width: Math.abs(b.x1 - b.x0), height: Math.abs(b.y1 - b.y0) });

function captureBox(el: HTMLElement, box: Box, name: string, turns: number): { image: AiImage; capture?: Capture } | null {
  const frame = el.getBoundingClientRect();
  const { left, top, width, height } = boxStyle(box);
  const x = left - el.scrollLeft + frame.left;
  const y = top - el.scrollTop + frame.top;
  const hits = Array.from(el.querySelectorAll<HTMLCanvasElement>("[data-canvas] canvas")).filter((c) => {
    const r = c.getBoundingClientRect();
    return r.width > 0 && r.right > x && r.left < x + width && r.bottom > y && r.top < y + height;
  });
  if (!hits.length) return null;
  const k = hits[0]!.width / hits[0]!.getBoundingClientRect().width;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(width * k));
  out.height = Math.max(1, Math.round(height * k));
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  for (const c of hits) {
    const r = c.getBoundingClientRect();
    ctx.drawImage(c, (r.left - x) * k, (r.top - y) * k, r.width * k, r.height * k);
  }
  const first = hits[0]!.getBoundingClientRect();
  const page = hits[0]!.closest<HTMLElement>("[data-page]")?.dataset.page;
  const capture = cleanCapture({ page: Number(page), ...turnRect({ x: (x - first.left) / first.width, y: (y - first.top) / first.height, w: width / first.width, h: height / first.height }, -turns) });
  return { image: canvasImage(out, `${name} page ${page ?? "?"}`), capture };
}

function Fold({ title, open, onToggle, label, children }: { title: string; open: boolean; onToggle: () => void; label: string; children: ReactNode }) {
  return (
    <>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex items-center gap-1 py-1.5 text-left text-sm font-medium">
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-300 motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} aria-hidden="true" />
        <span className="truncate">{title}</span>
      </button>
      <section aria-label={label} className={`min-h-0 overflow-y-auto transition-[visibility] duration-300 motion-reduce:transition-none ${open ? "visible" : "invisible"}`}>
        {children}
      </section>
    </>
  );
}

interface Props { resource: Resource; code: string; topics: Topic[]; onBack: () => void; spot?: Spot }

export function ReaderView({ resource, code, topics, onBack, spot }: Props) {
  const { still } = useAppActivity();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chapter, setChapter] = useState<string>("");
  const pagesRef = useRef<HTMLDivElement>(null);
  const { data: note } = useQuery({ queryKey: ["vault", "resource", resource.sidecar], queryFn: () => fetchRawNote(resource.sidecar) });

  useEffect(() => {
    requestFocus("resource", { code, slug: "_resource", title: resource.title || resource.name });
    return () => releaseFocus("resource");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resource.sidecar]);
  const meta = useMemo(() => (note ? parseFrontmatter(note.content).data : {}), [note]);
  const chapters = useMemo(() => chaptersOf(meta.chapters), [meta]);
  const scanned = useMemo(() => new Set(Array.isArray(meta.needs_ocr) ? meta.needs_ocr.map(Number) : []), [meta]);

  useEffect(() => {
    let live = true;
    let opened: PDFDocumentProxy | null = null;
    readVaultBinary(resource.pdf)
      .then((buf) => openPdf(new Uint8Array(buf)))
      .then(
        (d) => {
          opened = d;
          if (live) setDoc(d);
          else void d.loadingTask.destroy();
        },
        (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      live = false;
      if (opened) void opened.loadingTask.destroy();
    };
  }, [resource.pdf]);

  const toPage = (n: number | undefined, at = 0) => {
    const pane = pagesRef.current;
    const page = pane?.querySelector<HTMLElement>(`[data-page="${n}"]`);
    if (pane && page) pane.scrollTop = page.offsetTop + at * page.offsetHeight;
  };
  const pageNow = (): Spot | null => {
    const pane = pagesRef.current;
    const page = pane && Array.from(pane.querySelectorAll<HTMLElement>("[data-page]")).find((p) => p.offsetTop + p.offsetHeight > pane.scrollTop);
    return page ? { page: Number(page.dataset.page), at: (pane.scrollTop - page.offsetTop) / page.offsetHeight, left: pane.scrollLeft } : null;
  };

  const [full, setFull] = useState(false);
  const keepPage = useRef<Spot | null>(null);
  const toggleFull = () => {
    keepPage.current = pageNow();
    setFull((f) => !f);
  };
  useEffect(() => {
    if (keepPage.current) toPage(keepPage.current.page, keepPage.current.at);
    keepPage.current = null;
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) toggleFull();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  const [zoom, setZoom] = useState(spot?.zoom ?? 1);
  const [sharp, setSharp] = useState(1.5);
  const [turns, setTurns] = useState(0);
  const [ratio, setRatio] = useState<number | null>(null);
  const onRatio = useRef((r: number) => setRatio((old) => old ?? r)).current;
  const zoomNow = useRef(zoom);
  const zoomTarget = useRef(zoom);
  const zoomFrame = useRef(0);
  const zoomAt = useRef<{ x: number; y: number } | undefined>(undefined);
  const anchor = useRef<{ page: Element; fx: number; fy: number; x: number; y: number } | null>(null);
  const zoomStep = () => {
    const el = pagesRef.current;
    const gap = zoomTarget.current - zoomNow.current;
    const next = Math.abs(gap) < 0.004 ? zoomTarget.current : zoomNow.current + gap * 0.35;
    if (el) {
      const frame = el.getBoundingClientRect();
      const x = zoomAt.current?.x ?? frame.left + frame.width / 2;
      const y = zoomAt.current?.y ?? frame.top + frame.height / 2;
      const pages = Array.from(el.querySelectorAll("[data-page]"));
      const page = pages.find((p) => p.getBoundingClientRect().bottom > y) ?? pages[pages.length - 1];
      const r = page?.getBoundingClientRect();
      anchor.current = page && r && r.width > 0 && r.height > 0 ? { page, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height, x, y } : null;
    }
    zoomNow.current = next;
    setZoom(next);
    zoomFrame.current = next === zoomTarget.current ? 0 : requestAnimationFrame(zoomStep);
  };
  const zoomBy = (factor: number, at?: { x: number; y: number }) => {
    const to = clampZoom(zoomTarget.current * factor);
    zoomTarget.current = Math.abs(to - 1) < 1e-6 ? 1 : to;
    zoomAt.current = at;
    zoomFrame.current ||= requestAnimationFrame(zoomStep);
  };
  useEffect(() => {
    const el = pagesRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-Math.max(-10, Math.min(10, e.deltaY)) * 0.01), { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(zoomFrame.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const a = anchor.current;
    const el = pagesRef.current;
    anchor.current = null;
    if (!a || !el) return;
    const r = a.page.getBoundingClientRect();
    el.scrollTop += r.top + a.fy * r.height - a.y;
    el.scrollLeft += r.left + a.fx * r.width - a.x;
  }, [zoom]);
  useEffect(() => {
    const t = window.setTimeout(() => setSharp(zoom > 1.5 ? 3 : 1.5), 250);
    return () => window.clearTimeout(t);
  }, [zoom]);

  const [restored] = useState(() => restoreChats(resource.pdf));
  const [chats, setChats] = useState<{ id: number; key: string; image: AiImage; url: string; capture?: Capture; turns?: AskTurn[] }[]>(() =>
    restored.flatMap((c, i) => (c.image ? [{ id: i + 1, key: c.id, image: c.image, url: imageUrl(c.image), capture: c.capture, turns: c.turns }] : [])),
  );
  const [activeChat, setActiveChat] = useState(() => {
    const key = spot?.chat ?? [...restored].sort((a, b) => b.used - a.used)[0]?.id;
    return chats.find((c) => c.key === key)?.id ?? (readObservatorySettings().aiAskResource ? 0 : (chats[chats.length - 1]?.id ?? 0));
  });
  const nextChat = useRef(restored.length + 1);
  const closed = useRef(new Set<string>());
  const pdfKey = pdfChatId(resource.pdf);
  const rememberSpot = useRef<(place: Place) => void>(() => {});
  rememberSpot.current = (place) => {
    const left: Spot = { ...(pageNow() ?? spot), zoom: zoomTarget.current, chat: chats.find((c) => c.id === activeChat)?.key ?? pdfKey };
    for (const p of [place, here()]) if (p.pdf === resource.pdf) p.spot = left;
  };
  useLayoutEffect(() => {
    const place = here();
    return () => rememberSpot.current(place);
  }, []);
  const pdfTurns = useMemo(() => restored.find((c) => c.id === pdfKey)?.turns, [restored, pdfKey]);
  const closeChat = (id: number) => {
    const rest = chats.filter((c) => c.id !== id);
    const gone = chats.find((c) => c.id === id);
    if (gone) {
      closed.current.add(gone.key);
      deleteChat(gone.key);
    }
    setChats(rest);
    if (id === activeChat) setActiveChat(rest[rest.length - 1]?.id ?? 0);
  };

  const [marks, setMarks] = useState<Mark[]>(() => loadMarks(resource.pdf));
  const [showMarks, setShowMarks] = useState(true);
  useEffect(() => saveMarks(resource.pdf, marks), [resource.pdf, marks]);
  const addMarks = (fresh: Mark[]) => fresh.length && setMarks((old) => mergeMarks(old, fresh));
  const deleteMark = useCallback((id: string) => setMarks((old) => old.filter((x) => x.id !== id)), []);
  const moveMark = useCallback((id: string, to: Rect) => setMarks((old) => old.map((x) => (x.id === id ? { ...x, x: to.x, y: to.y, w: to.w, h: to.h } : x))), []);
  const marksByPage = useMemo(() => {
    const by = new Map<number, Mark[]>();
    for (const x of marks) by.set(x.page, [...(by.get(x.page) ?? []), x]);
    return by;
  }, [marks]);
  const lastReply = (turns: AskTurn[]) => {
    const t = turns[turns.length - 1];
    return t?.role === "assistant" ? parseMarkBlocks(splitMarks(t.text).blocks) : [];
  };
  const onPdfTurns = (turns: AskTurn[]) => {
    saveChat({ id: pdfKey, resource: resource.pdf, turns });
    const raw = lastReply(turns);
    if (doc && raw.length) void anchorPdfMarks(raw, (n) => readPageItems(doc, n)).then(addMarks, () => undefined);
  };
  const onRegionTurns = (c: { key: string; image: AiImage; capture?: Capture }) => (turns: AskTurn[]) => {
    if (closed.current.has(c.key)) return;
    saveChat({ id: c.key, resource: resource.pdf, image: c.image, capture: c.capture, turns });
    const raw = lastReply(turns);
    if (c.capture && raw.length) addMarks(regionMarks(raw, c.capture));
  };
  const [box, setBox] = useState<Box | null>(null);
  const [aiOpen, setAiOpen] = useState(true);
  const [poolOpen, setPoolOpen] = useState(true);
  const startBox = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = pagesRef.current;
    if (!el || e.button !== 0 || (e.target as Element).closest("[data-ocr]")) return;
    const frame = el.getBoundingClientRect();
    if (el.clientWidth && (e.clientX - frame.left > el.clientWidth || e.clientY - frame.top > el.clientHeight)) return;
    const point = (ev: { clientX: number; clientY: number }) => {
      const f = el.getBoundingClientRect();
      return { x: ev.clientX - f.left + el.scrollLeft, y: ev.clientY - f.top + el.scrollTop };
    };
    const from = point(e);
    let last: Box | null = null;
    const move = (ev: MouseEvent) => {
      const to = point(ev);
      last = { x0: from.x, y0: from.y, x1: to.x, y1: to.y };
      setBox(last);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setBox(null);
      const drawn = last as Box | null;
      if (!drawn || Math.abs(drawn.x1 - drawn.x0) < 8 || Math.abs(drawn.y1 - drawn.y0) < 8) return;
      const shot = captureBox(el, drawn, resource.name, turns);
      if (!shot) return;
      const id = nextChat.current++;
      setChats((c) => [...c, { id, key: newChatId(), image: shot.image, url: imageUrl(shot.image), capture: shot.capture }]);
      setActiveChat(id);
      setAiOpen(true);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    e.preventDefault();
  };
  useShortcut("observatory.zoomIn", () => zoomBy(1.25));
  useShortcut("observatory.zoomOut", () => zoomBy(0.8));
  useShortcut("observatory.back", onBack);
  useShortcut("observatory.fullScreen", toggleFull);
  const paneHeight = full ? "h-[calc(100vh-5rem)]" : "h-[75vh]";

  useEffect(() => {
    if (!spot?.page) return;
    toPage(spot.page, spot.at);
    if (pagesRef.current) pagesRef.current.scrollLeft = spot.left ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, ratio]);
  const { aiAskResource } = useObservatorySettings();
  const askScope = useMemo<AskScope>(
    () => ({ courses: [], topics: [], resources: [{ pdf: resource.pdf, sidecar: resource.sidecar, title: resource.title || resource.name, type: resource.type, code }] }),
    [resource, code],
  );

  const [sections, setSections] = useState<Section[]>([]);
  const [section, setSection] = useState("");
  useEffect(() => {
    if (!doc || !chapters.length) return;
    let live = true;
    const ranges = chapters.map((c) => ({ number: c.number, title: c.title, startPage: c.start, endPage: c.end }));
    (async () => {
      const marked = detectSections({ pages: [], outline: await readOutline(doc) }, ranges);
      const found = marked.length ? marked : detectSections(await readPdf(doc), ranges);
      if (live) setSections(found);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [doc, chapters]);

  const current = chapters.find((c) => c.number === chapter) ?? chapters[0];
  const currentSections = current ? sections.filter((s) => s.startPage >= current.start && s.startPage <= current.end) : [];
  const jump = (value: string) => {
    setChapter(value);
    setSection("");
    toPage(chapters.find((c) => c.number === value)?.start);
  };

  const poolPath =
    resource.type === "textbook"
      ? chapterPoolPath(resource.sidecar, current?.number ?? "0")
      : resource.type === "question-sheet" || resource.type === "slides" || Array.isArray(meta.items)
        ? resource.sidecar
        : null;

  return (
    <m.div
      className={full ? "fixed inset-0 z-50 space-y-3 bg-background p-4" : "space-y-3"}
      initial={false}
      animate={full ? { opacity: [0.8, 1], scale: [0.97, 1] } : { opacity: [0.9, 1], scale: [1.02, 1] }}
      transition={still ? { duration: 0 } : { duration: 0.2, ease: "easeOut" }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <IconButton icon={ArrowLeft} label="Resources" variant="ghost" onClick={onBack} />
        <h3 className="font-medium truncate">{resource.title || resource.name}</h3>
        <FindQuestionsButton jobs={[{ resource, code, topics }]} label={`Find questions in ${resource.name} with AI`} />
        {isDesktop() && (
          <IconButton
            variant="ghost"
            icon={FolderOpen}
            label="Show in File Explorer"
            hint="Opens its folder with the file selected"
            action={async () => {
              await revealVaultPath(resource.pdf).catch((err: unknown) => toast.error("Could not open the folder", { description: errorText(err) }));
              return false;
            }}
          />
        )}
        <IconButton
          variant="ghost"
          icon={full ? Minimize2 : Maximize2}
          label={full ? "Exit full screen" : "Full screen"}
          hint="F"
          aria-pressed={full}
          action={() => {
            toggleFull();
            return false;
          }}
        />
        {marks.length > 0 && (
          <IconButton
            variant="ghost"
            icon={showMarks ? EyeOff : Eye}
            label={showMarks ? "Hide AI marks" : "Show AI marks"}
            hint={`${marks.length} on this PDF`}
            aria-pressed={showMarks}
            action={() => {
              setShowMarks((v) => !v);
              return false;
            }}
          />
        )}
        <IconButton variant="ghost" icon={RotateCcw} label="Rotate left" hint="90° counterclockwise" action={() => (setTurns((t) => (t + 1) % 4), false)} />
        <IconButton variant="ghost" icon={ZoomOut} label="Zoom out" hint={`${keyLabel("observatory.zoomOut")}, or Ctrl + scroll`} disabled={zoom <= 0.5} action={() => (zoomBy(0.8), false)} />
        <IconButton variant="ghost" icon={ZoomIn} label="Zoom in" hint={`${keyLabel("observatory.zoomIn")}, or Ctrl + scroll`} disabled={zoom >= 3} action={() => (zoomBy(1.25), false)} />
        {zoom !== 1 && (
          <Button variant="ghost" size="sm" className="tabular-nums" aria-label="Reset zoom" onClick={() => zoomBy(1 / zoomTarget.current)}>
            {Math.round(zoom * 100)}%
          </Button>
        )}
        {chapters.length > 0 && (
          <ThemedSelect
            aria-label="Chapter"
            className="w-56 h-8 ml-auto"
            value={current?.number ?? ""}
            options={chapters.map((c) => ({ value: c.number, label: `${c.number}. ${c.title} (pp. ${c.start}-${c.end})` }))}
            onChange={jump}
          />
        )}
        {currentSections.length > 0 && (
          <ThemedSelect
            aria-label="Subchapter"
            className="w-56 h-8"
            placeholder="Subchapter…"
            value={section}
            options={currentSections.map((s) => ({ value: s.number, label: `${s.number} ${s.title} (p. ${s.startPage})` }))}
            onChange={(value) => {
              setSection(value);
              toPage(currentSections.find((s) => s.number === value)?.startPage);
            }}
          />
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div ref={pagesRef} className={`relative ${paneHeight} cursor-crosshair overflow-auto pr-1`} onMouseDown={startBox}>
          <div className="mx-auto space-y-4" style={{ width: `${zoom * 100}%` }}>
            {error && <p className="text-sm text-destructive">Could not open the PDF: {error}</p>}
            {!doc && !error && <SkeletonLines count={6} />}
            {doc && Array.from({ length: doc.numPages }, (_, i) => <PageView key={i + 1} doc={doc} n={i + 1} scanned={scanned.has(i + 1)} scale={sharp} turns={turns} ratio={ratio ?? 1.3} onRatio={onRatio} marks={showMarks ? (marksByPage.get(i + 1) ?? NO_MARKS) : NO_MARKS} onDeleteMark={deleteMark} onMoveMark={moveMark} />)}
          </div>
          {doc && <div aria-hidden="true" className="h-[50vh]" />}
          {box && <div className="pointer-events-none absolute rounded-sm border-2 border-sky-500 bg-sky-500/15" style={boxStyle(box)} />}
        </div>
        <aside
          className={`grid ${paneHeight} transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none`}
          style={{ gridTemplateRows: `auto ${aiOpen ? 3 : 0}fr${poolPath ? ` auto ${poolOpen ? 2 : 0}fr` : ""}` }}
        >
          <Fold title="AI" label="AI" open={aiOpen} onToggle={() => setAiOpen((o) => !o)}>
            {chats.length + (aiAskResource ? 1 : 0) > 1 && (
              <div role="group" aria-label="Chats" className="sticky top-0 z-10 flex gap-1.5 overflow-x-auto bg-background p-1">
                {aiAskResource && (
                  <GlassTip label="Chat about the whole PDF">
                    <button
                    type="button"
                    aria-label="Chat about the whole PDF"
                    aria-pressed={activeChat === 0}
                    onClick={() => setActiveChat(0)}
                    className={`flex h-10 w-14 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:opacity-80 items-center justify-center rounded border transition-opacity ${activeChat === 0 ? "border-sky-500 ring-1 ring-sky-500" : "border-border/60 opacity-60 hover:opacity-100"}`}
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  </button>
                  </GlassTip>
                )}
                {chats.map((c, i) => (
                  <GlassTip key={c.id} label={`Chat ${i + 1}`}>
                    <button
                    type="button"
                    aria-label={`Chat ${i + 1}`}
                    aria-pressed={c.id === activeChat}
                    onClick={() => setActiveChat(c.id)}
                    className={`h-10 w-14 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:opacity-80 overflow-hidden rounded border bg-white transition-opacity ${c.id === activeChat ? "border-sky-500 ring-1 ring-sky-500" : "border-border/60 opacity-60 hover:opacity-100"}`}
                  >
                    <img src={c.url} alt="" className="h-full w-full object-cover object-left-top" />
                  </button>
                  </GlassTip>
                ))}
              </div>
            )}
            {aiAskResource ? (
              <div hidden={activeChat !== 0}>
                <ReaderAi image={null} onClear={() => {}} scope={askScope} onPage={toPage} turns={pdfTurns} onTurns={onPdfTurns} />
              </div>
            ) : (
              chats.length === 0 && <ReaderAi image={null} onClear={() => {}} />
            )}
            {chats.map((c) => (
              <div key={c.id} hidden={c.id !== activeChat}>
                <ReaderAi image={c.image} onClear={() => closeChat(c.id)} turns={c.turns} onTurns={onRegionTurns(c)} />
              </div>
            ))}
          </Fold>
          {poolPath && (
            <Fold title={`Questions${current ? `: ${current.title || `Chapter ${current.number}`}` : ""}`} label="Questions" open={poolOpen} onToggle={() => setPoolOpen((o) => !o)}>
              <PoolView key={poolPath} path={poolPath} code={code} topics={topics} doc={doc} type={resource.type === "slides" ? "card" : "worked"} />
            </Fold>
          )}
        </aside>
      </div>
    </m.div>
  );
}
