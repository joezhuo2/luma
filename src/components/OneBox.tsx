import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Briefcase, CalendarCheck2, CheckSquare, CircleAlert, FileText, Loader2, MessageCircleQuestion, Mic, PenLine, Repeat, Smile, Square, Timer, Undo2 } from "lucide-react";
import { BrowserAskCard } from "@/components/BrowserAsk";
import { IconButton } from "@/components/ui/icon-button";
import { VOICE_LABEL, useVoice } from "@/lib/ai/voice";
import { boxBusy, readMode, type BoxMode, type BoxRun, type BoxState, type BoxTarget } from "@/lib/ai/oneBox";

const DRAFT_KEY = "luna-box-draft";
const ICONS: Record<string, React.ElementType> = { habit: Repeat, mood: Smile, task: CheckSquare, job: Briefcase, note: FileText, focus: Timer, failed: CircleAlert };
const EXAMPLE: Record<BoxMode, string> = {
  log: "gym, bench 115 3x6, tired, follow up with Wafer Monday",
  ask: "How do I trade on days I slept badly?",
};
const MODES: { id: BoxMode; label: string; icon: React.ElementType; iconAway: string; textAway: string }[] = [
  { id: "log", label: "Log", icon: PenLine, iconAway: "-rotate-45 scale-50", textAway: "-translate-x-4" },
  { id: "ask", label: "Ask", icon: MessageCircleQuestion, iconAway: "rotate-45 scale-50", textAway: "translate-x-4" },
];
const GLIDE = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";
const swap = (on: boolean, away: string) => `col-start-1 row-start-1 transition-[opacity,transform,filter] ${GLIDE} ${on ? "" : `opacity-0 blur-[3px] ${away}`}`;

const readDraft = () => {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
};

const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

/** One place to log anything or ask anything. The caller runs it and passes back the state. */
export function OneBox({
  state,
  start = "",
  mode: first = "log",
  onRun,
  onUndo,
  onStop,
  onOpen,
  onClose,
  onBrowser,
}: {
  state: BoxState | null;
  start?: string;
  mode?: BoxMode;
  onRun: (run: Pick<BoxRun, "mode" | "text">) => void;
  onUndo: () => void;
  onStop: () => void;
  onOpen: (target: BoxTarget) => void;
  onClose: () => void;
  onBrowser: (id: string, allow: boolean) => void;
}) {
  const [text, setText] = useState(() => start || readDraft());
  const [mode, setMode] = useState<BoxMode>(first);
  const [heard, setHeard] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = boxBusy(state);

  useEffect(() => {
    try {
      if (text) localStorage.setItem(DRAFT_KEY, text);
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Storage blocked: the draft lives as long as the window.
    }
  }, [text]);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  useEffect(() => {
    if (state?.phase === "saved") setText(state.rest);
    if (state?.phase === "answer" && state.done) setText("");
  }, [state]);

  const voice = useVoice(
    (said) => {
      setHeard(null);
      setText((t) => (t.trim() ? `${t.trimEnd()} ${said}` : said));
      input.current?.focus();
    },
    (error) => setHeard(error),
  );
  const { phase, toggle } = voice;
  useEffect(() => {
    const onBlur = () => phase === "listening" && toggle();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [phase, toggle]);

  const send = () => {
    if (busy || !text.trim()) return;
    setHeard(null);
    const run = readMode(text, mode);
    setMode(run);
    onRun({ mode: run, text });
  };

  const status = phase === "listening" ? "Listening. Click the square when you are done." : phase === "writing" ? "Writing it down on this PC. The first time it downloads the speech model (about 80 MB)." : phase === "starting" ? "Starting the microphone" : heard;

  return (
    <div
      className="flex min-h-0 flex-col text-foreground"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (phase !== "off") voice.cancel();
        else if (busy) onStop();
        else onClose();
      }}
    >
      <form
        className="search-overlay-divider flex items-start gap-3 border-b px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <span className="mt-1.5 grid h-5 w-5 shrink-0 text-muted-foreground/60" aria-hidden="true">
          {MODES.map(({ id, icon: Icon, iconAway }) => (
            <Icon key={id} className={`h-5 w-5 ${swap(mode === id, iconAway)}`} />
          ))}
        </span>
        <div className="relative min-w-0 flex-1">
          <div className={`pointer-events-none absolute inset-x-0 top-0 grid select-none overflow-hidden py-1 text-base leading-6 text-muted-foreground/50 transition-opacity duration-100 ${text ? "opacity-0" : ""}`} aria-hidden="true">
            {MODES.map(({ id, textAway }) => (
              <span key={id} className={`truncate ${swap(mode === id, textAway)}`}>
                {EXAMPLE[id]}
              </span>
            ))}
          </div>
          <textarea
            ref={input}
            autoFocus
            rows={1}
            value={text}
            maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            aria-label={mode === "ask" ? "Ask about your life" : "Log anything"}
            aria-describedby="box-status"
            className="relative block min-h-8 w-full resize-none bg-transparent py-1 text-base leading-6 outline-none scrollbar-thin"
          />
        </div>
        <IconButton
          icon={phase === "off" ? Mic : phase === "listening" ? Square : Loader2}
          label={VOICE_LABEL[phase]}
          variant="ghost"
          spinning={phase === "starting" || phase === "writing"}
          className={phase === "listening" ? "shrink-0 bg-destructive/20 text-destructive hover:bg-destructive/30 hover:text-destructive" : "shrink-0 text-muted-foreground"}
          onClick={toggle}
          disabled={busy}
          aria-pressed={phase === "listening"}
        />
        {busy ? (
          <IconButton icon={Square} label="Stop" variant="default" className="shrink-0" onClick={onStop} />
        ) : (
          <IconButton icon={ArrowUp} type="submit" label={mode === "ask" ? "Ask" : "Log"} variant="default" className="shrink-0" disabled={!text.trim()} />
        )}
      </form>

      <div className="flex min-h-9 items-center gap-3 px-5 py-3">
        <div className="relative grid shrink-0 grid-cols-2 rounded-xl border border-foreground/10 bg-foreground/5 p-1" role="radiogroup" aria-label="What to do with the text">
          <span aria-hidden="true" className={`absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-primary shadow-sm transition-transform ${GLIDE} ${mode === "ask" ? "translate-x-full" : ""}`} />
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => {
                setMode(m.id);
                input.current?.focus();
              }}
              className={`relative h-7 rounded-lg px-3 text-sm font-medium transition-colors ${RING} ${mode === m.id ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p id="box-status" role="status" className={`min-w-0 flex-1 text-xs leading-4 ${state?.phase === "failed" || heard ? "text-destructive" : "text-muted-foreground"}`}>
          {status ??
            (state?.phase === "working"
              ? `${state.text}…`
              : state?.phase === "failed"
                ? state.message
                : state?.phase === "undone"
                  ? "Undone. Nothing was kept."
                  : state?.phase === "saved"
                    ? (state.ask ?? state.hint ?? "Saved")
                    : "")}
        </p>
        {state?.phase === "saved" && state.canUndo && <IconButton icon={Undo2} label="Undo" variant="ghost" className="shrink-0" onClick={onUndo} />}
      </div>

      {state?.phase === "saved" && state.lines.length > 0 && (
        <ul className="search-overlay-divider grid max-h-72 gap-1 overflow-y-auto border-t p-2 duration-200 animate-in fade-in-0 scrollbar-thin" aria-label="Saved">
          {state.lines.map((line, i) => {
            const Icon = ICONS[line.icon] ?? CalendarCheck2;
            return (
              <li key={i} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${line.icon === "failed" ? "bg-destructive/15 text-destructive" : "search-overlay-icon"}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 break-words font-medium">{line.text}</span>
                <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground">{line.label}</span>
              </li>
            );
          })}
        </ul>
      )}

      {state?.phase === "browser" && (
        <div className="px-5 pb-4">
          <BrowserAskCard state={state} onAnswer={onBrowser} />
        </div>
      )}
      {state?.phase === "answer" && (
        <div className="search-overlay-divider max-h-96 overflow-y-auto border-t px-5 py-3 scrollbar-thin" aria-live="polite" aria-busy={!state.done}>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{state.text}</p>
          {state.sources.length > 0 && (
            <ul className="search-overlay-divider -mx-3 mt-3 grid gap-1 border-t pt-2" aria-label="Sources">
              {state.sources.map((s) => {
                const label = (
                  <>
                    <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{s.n}</span>
                    <span className="min-w-0 truncate">{s.title}</span>
                    <span className="min-w-0 truncate text-muted-foreground">{s.detail}</span>
                  </>
                );
                const row = "flex h-8 w-full items-center gap-2 rounded-lg px-3 text-left text-xs";
                return (
                  <li key={s.n}>
                    {s.open ? (
                      <button type="button" onClick={() => onOpen(s.open!)} title={`Open ${s.title}`} className={`${row} transition-colors hover:bg-primary/10 ${RING}`}>
                        {label}
                      </button>
                    ) : (
                      <div className={row}>{label}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
