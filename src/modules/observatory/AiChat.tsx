import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Send, X } from "lucide-react";
import { toast } from "sonner";
import { BrowserAsk } from "@/components/BrowserAsk";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { AiStreamEvent } from "@/lib/ai";
import { stickBottom } from "@/lib/stickBottom";
import { parseCitations, type AskSource, type AskTurn } from "./aiAsk";
import { errorText } from "./errorText";
import { splitMarks } from "./marks";
import { PROSE } from "./QuestionEditor";
import { selectedText, splitQuote, withQuote } from "./quote";

const PAINT_MS = 60;
const SELECT_MS = 120;

export type ChatRun = (turns: AskTurn[], onEvent: (e: AiStreamEvent) => void, onSources: (sent: AskSource[]) => void, signal: AbortSignal, browser: string) => Promise<void>;

function Reply({ turn, live, finding, onSource, stripMarks }: { turn: AskTurn; live: boolean; finding: boolean; onSource?: (s: AskSource) => void; stripMarks: boolean }) {
  const shown = stripMarks ? splitMarks(turn.text, live).text : turn.text;
  const thinkingNow = live && !shown;
  const status = finding && !turn.sources ? "Finding the pages…" : "Thinking…";
  const { text, cited } = turn.sources ? parseCitations(shown, turn.sources) : { text: shown, cited: [] };
  const listed = cited.length || live ? cited : (turn.sources ?? []);
  return (
    <div className="space-y-2">
      {turn.thinking ? (
        <details open={thinkingNow} className="rounded-md border border-border/60 px-3 py-2 text-xs text-muted-foreground">
          <summary className={`cursor-pointer select-none ${thinkingNow ? "motion-safe:animate-pulse" : ""}`}>{thinkingNow ? "Thinking…" : "Thinking"}</summary>
          <p className="mt-2 whitespace-pre-wrap">{turn.thinking}</p>
        </details>
      ) : (
        thinkingNow && <p className="text-xs text-muted-foreground motion-safe:animate-pulse" role="status">{status}</p>
      )}
      {text && (
        <div className={PROSE}>
          <Markdown>{text}</Markdown>
          {live && <span aria-hidden="true" className="inline-block h-4 w-1.5 rounded-sm bg-foreground/70 motion-safe:animate-pulse" />}
        </div>
      )}
      {turn.truncated && <p className="text-xs text-amber-300">The reply was cut off before it finished.</p>}
      {listed.length > 0 && (
        <ol aria-label={cited.length ? "Sources" : "Pages read"} className="space-y-0.5 text-xs">
          {listed.map((s, i) => (
            <li key={s.key}>
              <button type="button" className="text-left text-primary hover:underline disabled:text-muted-foreground disabled:no-underline" disabled={!onSource} onClick={() => onSource?.(s)}>
                {cited.length ? `[${i + 1}] ` : ""}
                {s.label}
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Asked({ turn }: { turn: string }) {
  const { quote, text } = splitQuote(turn);
  return (
    <div className="ml-6 space-y-1.5 rounded-lg bg-primary/10 px-3 py-2 text-sm">
      {quote && <blockquote className="line-clamp-3 whitespace-pre-wrap border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">{quote}</blockquote>}
      <p className="whitespace-pre-wrap">{text}</p>
    </div>
  );
}

interface Props {
  run: ChatRun;
  label: string;
  placeholder: string;
  defaultAsk?: string;
  autoAsk?: boolean;
  finding?: boolean;
  onSource?: (s: AskSource) => void;
  initialTurns?: AskTurn[];
  onTurns?: (turns: AskTurn[]) => void;
  stripMarks?: boolean;
  fill?: boolean;
  quotes?: boolean;
  quoteFrom?: RefObject<HTMLElement>;
  children?: ReactNode;
}

export function AiChat({ run, label, placeholder, defaultAsk, autoAsk, finding = false, onSource, initialTurns, onTurns, stripMarks = false, fill = false, quotes = true, quoteFrom, children }: Props) {
  const [unanswered] = useState(() => {
    const last = initialTurns?.[initialTurns.length - 1];
    return last?.role === "user" ? splitQuote(last.text) : null;
  });
  const [turns, setTurns] = useState<AskTurn[]>(() => (unanswered ? initialTurns!.slice(0, -1) : (initialTurns ?? [])));
  const [live, setLive] = useState<AskTurn | null>(null);
  const [browser] = useState(() => `study:${crypto.randomUUID()}`);
  const [draft, setDraft] = useState(unanswered?.text ?? "");
  const [quote, setQuote] = useState(unanswered?.quote ?? "");
  const started = useRef(!!initialTurns?.length);
  const stop = useRef<AbortController | null>(null);
  const saveUnfinished = useRef<(() => void) | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [stick] = useState(() => stickBottom());

  useEffect(
    () => () => {
      stop.current?.abort();
      saveUnfinished.current?.();
    },
    [],
  );

  const visibleBox = () => (end.current?.offsetParent ? end.current.closest("section, [role=dialog]") : null);

  useEffect(() => {
    const box = end.current?.closest("section, [role=dialog]");
    if (!box) return;
    const onScroll = () => visibleBox() && stick.scrolled(box);
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => box.removeEventListener("scroll", onScroll);
  }, [stick]);

  useLayoutEffect(() => {
    const box = visibleBox();
    if (live && box) stick.follow(box);
  }, [live, stick]);

  useEffect(() => {
    if (!quotes) return;
    let timer = 0;
    const areas = () => [log.current, quoteFrom?.current ?? null];
    const selected = () => areas().map(selectedText).find(Boolean) ?? "";
    const onSelect = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const anchor = window.getSelection()?.anchorNode;
        const text = selected();
        if (text || (anchor && areas().some((a) => a?.contains(anchor)))) setQuote(text);
      }, SELECT_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.key === " " || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
      const text = selected();
      if (!text) return;
      e.stopPropagation();
      window.clearTimeout(timer);
      setQuote(text);
      input.current?.focus();
    };
    document.addEventListener("selectionchange", onSelect);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelect);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [quotes, quoteFrom]);

  const send = async (ask: string) => {
    if (live || !ask) return;
    const text = withQuote(quote, ask);
    const next: AskTurn[] = [...turns, { role: "user", text }];
    const reply: AskTurn = { role: "assistant", text: "" };
    const ctl = new AbortController();
    let timer = 0;
    const paint = () => {
      timer ||= window.setTimeout(() => {
        timer = 0;
        setLive({ ...reply });
      }, PAINT_MS);
    };
    stop.current = ctl;
    saveUnfinished.current = () => {
      const partial = reply.text.trim();
      onTurns?.(partial ? [...next, { ...reply, text: partial, truncated: true }] : next);
    };
    stick.reset();
    setTurns(next);
    setDraft("");
    setQuote("");
    setLive(reply);
    try {
      await run(
        next,
        (e) => {
          if (e.type === "done") reply.truncated = e.truncated;
          else if (e.type !== "usage") reply[e.type] = (reply[e.type] ?? "") + e.text;
          paint();
        },
        (sent) => {
          reply.sources = sent;
          paint();
        },
        ctl.signal,
        browser,
      );
      if (!reply.text.trim()) throw new Error("The AI reply was empty");
      const done = [...next, { ...reply, text: reply.text.trim() }];
      setTurns(done);
      if (!ctl.signal.aborted) onTurns?.(done);
    } catch (err) {
      if (ctl.signal.aborted) return;
      setTurns(turns);
      setDraft(ask);
      setQuote(quote);
      toast.error("Could not ask the AI", { description: errorText(err) });
    } finally {
      window.clearTimeout(timer);
      saveUnfinished.current = null;
      if (!ctl.signal.aborted) setLive(null);
    }
  };

  useEffect(() => {
    if (!autoAsk || !defaultAsk || started.current) return;
    started.current = true;
    void send(defaultAsk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`space-y-3 p-1 ${fill ? "flex min-h-full flex-col" : ""}`}>
      {children}
      <div ref={log} className={`space-y-3 ${fill ? "flex-1" : "empty:hidden"}`}>
        {turns.map((t, i) =>
          t.role === "user" ? <Asked key={i} turn={t.text} /> : <Reply key={i} turn={t} live={false} finding={finding} onSource={onSource} stripMarks={stripMarks} />,
        )}
        {live && <Reply turn={live} live finding={finding} onSource={onSource} stripMarks={stripMarks} />}
        {live && <BrowserAsk chat={browser} />}
      </div>
      <form
        className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-end gap-2 bg-background/90 px-1 pb-3 pt-2 backdrop-blur-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft.trim() || defaultAsk || "");
        }}
      >
        {quote && (
          <div className="flex w-full items-start gap-2 rounded-md bg-primary/10 px-2 py-1 text-xs text-muted-foreground">
            <p className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap">{quote}</p>
            <button type="button" aria-label="Do not ask about the highlighted text" className="shrink-0 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setQuote("")}>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
        <Textarea
          ref={input}
          aria-label={label}
          rows={2}
          className="min-h-0 w-auto min-w-0 flex-1 resize-none text-sm"
          placeholder={quote ? "Ask about the highlighted text" : turns.length ? "Ask a follow-up" : placeholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <Button type="submit" size="icon" className="h-8 w-8 shrink-0" disabled={!!live} aria-label="Ask the AI">
          <Send className="h-4 w-4" />
        </Button>
      </form>
      <div ref={end} />
    </div>
  );
}
