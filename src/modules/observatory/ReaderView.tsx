import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { releaseFocus, requestFocus } from "./focus";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { m } from "framer-motion";
import { ArrowLeft, ChevronDown, Eye, EyeOff, FileText, FolderOpen, Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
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
import { imageUrl, type AiImage } from "./aiImages";
import { boxStyle, captureBox, type Box } from "./captureBox";
import { deleteChat, newChatId, pdfChatId, restoreChats, saveChat } from "./chatStore";
import { errorText } from "./errorText";
import { anchorPdfMarks, loadMarks, mergeMarks, parseMarkBlocks, regionMarks, saveMarks, splitMarks, type Capture, type Mark, type Rect } from "./marks";
import type { Topic } from "./model";
import { FindQuestionsButton } from "./FindQuestions";
import { here, type Place, type Spot } from "./places";
import { PageView } from "./PageView";
import { PoolView } from "./PoolView";
import { ReaderAi } from "./ReaderAi";
import type { Resource } from "./resources/ingest";
import { detectSections, type Section } from "./resources/chapters";
import { openPdf, readOutline, readPageItems, readPdf } from "./resources/pdf";
import { chapterPoolPath } from "./resources/process";
import { readObservatorySettings, useObservatorySettings } from "./settings";
import { useSmoothZoom } from "./useSmoothZoom";

interface BookChapter { number: string; title: string; start: number; end: number }

const chaptersOf = (v: unknown): BookChapter[] =>
  Array.isArray(v)
    ? v.flatMap((c: Record<string, unknown>) =>
        c?.number != null && Number(c.start) > 0 ? [{ number: String(c.number), title: String(c.title ?? ""), start: Number(c.start), end: Number(c.end ?? c.start) }] : [])
    : [];

const NO_MARKS: Mark[] = [];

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
  const { zoom, sharp, zoomBy, zoomTarget } = useSmoothZoom(pagesRef, spot?.zoom ?? 1);
  const [turns, setTurns] = useState(0);
  const [ratio, setRatio] = useState<number | null>(null);
  const onRatio = useRef((r: number) => setRatio((old) => old ?? r)).current;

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
