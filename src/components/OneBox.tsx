import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Briefcase, CalendarCheck2, CheckSquare, CircleAlert, FileText, Loader2, Mic, Repeat, Smile, Square, Timer, Undo2 } from "lucide-react";
import { VOICE_LABEL, useVoice } from "@/lib/voice";
import { readMode, type BoxMode, type BoxRun, type BoxState, type BoxTarget } from "@/lib/oneBox";

const DRAFT_KEY = "luma-box-draft";
const ICONS: Record<string, React.ElementType> = { habit: Repeat, mood: Smile, task: CheckSquare, job: Briefcase, note: FileText, focus: Timer, failed: CircleAlert };
const EXAMPLE: Record<BoxMode, string> = {
  log: "gym, bench 115 3x6, tired, follow up with Wafer Monday",
  ask: "How do I trade on days I slept badly?",
};
const MODES: { id: BoxMode; label: string }[] = [
  { id: "log", label: "Log" },
  { id: "ask", label: "Ask" },
];

const readDraft = () => {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
};

const button =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 active:bg-white/20 disabled:pointer-events-none disabled:opacity-40";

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
}: {
  state: BoxState | null;
  start?: string;
  mode?: BoxMode;
  onRun: (run: Pick<BoxRun, "mode" | "text">) => void;
  onUndo: () => void;
  onStop: () => void;
  onOpen: (target: BoxTarget) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(() => start || readDraft());
  const [mode, setMode] = useState<BoxMode>(first);
  const [heard, setHeard] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = state?.phase === "working" || (state?.phase === "answer" && !state.done);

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
      className="flex min-h-0 flex-col gap-3 p-4 text-white"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (phase !== "off") voice.cancel();
        else if (busy) onStop();
        else onClose();
      }}
    >
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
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
          placeholder={EXAMPLE[mode]}
          className="min-h-8 w-full resize-none bg-transparent py-1 text-base leading-6 outline-none [scrollbar-width:thin] placeholder:text-white/35"
        />
        <button type="button" className={`${button} ${phase === "listening" ? "bg-rose-500/25 text-rose-200 hover:bg-rose-500/35" : ""}`} onClick={toggle} disabled={busy} title={VOICE_LABEL[phase]} aria-label={VOICE_LABEL[phase]} aria-pressed={phase === "listening"}>
          {phase === "off" ? <Mic className="h-4 w-4" /> : phase === "listening" ? <Square className="h-3.5 w-3.5 fill-current" /> : <Loader2 className="h-4 w-4 animate-spin" />}
        </button>
        {busy ? (
          <button type="button" className={`${button} bg-white/15 text-white`} onClick={onStop} title="Stop" aria-label="Stop">
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button type="submit" className={`${button} bg-white/15 text-white`} disabled={!text.trim()} title={mode === "ask" ? "Ask" : "Log"} aria-label={mode === "ask" ? "Ask" : "Log"}>
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </form>

      <div className="flex min-h-7 items-center gap-3">
        <div className="relative grid shrink-0 grid-cols-2 rounded-lg bg-white/10 p-0.5" role="radiogroup" aria-label="What to do with the text">
          <span aria-hidden="true" className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-white/15 transition-transform duration-200 ease-out motion-reduce:transition-none ${mode === "ask" ? "translate-x-full" : ""}`} />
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
              className={`relative h-6 rounded-md px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${mode === m.id ? "text-white" : "text-white/60 hover:text-white"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p id="box-status" role="status" className={`min-w-0 flex-1 text-xs leading-4 ${state?.phase === "failed" || heard ? "text-rose-300" : "text-white/60"}`}>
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
        {state?.phase === "saved" && state.canUndo && (
          <button type="button" onClick={onUndo} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60">
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            Undo
          </button>
        )}
      </div>

      {state?.phase === "saved" && state.lines.length > 0 && (
        <ul className="grid max-h-72 gap-1 overflow-y-auto animate-in fade-in-0 duration-200" aria-label="Saved">
          {state.lines.map((line, i) => {
            const Icon = ICONS[line.icon] ?? CalendarCheck2;
            return (
              <li key={i} className={`flex items-start gap-3 rounded-lg px-3 py-2 text-sm ${line.icon === "failed" ? "bg-rose-500/15" : "bg-white/5"}`}>
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-white/60" aria-hidden="true" />
                <span className="w-20 shrink-0 truncate text-white/60">{line.label}</span>
                <span className="min-w-0 break-words">{line.text}</span>
              </li>
            );
          })}
        </ul>
      )}

      {state?.phase === "answer" && (
        <div className="max-h-96 overflow-y-auto rounded-lg bg-white/5 px-3 py-2 [scrollbar-width:thin]" aria-live="polite" aria-busy={!state.done}>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{state.text}</p>
          {state.sources.length > 0 && (
            <ul className="mt-3 grid gap-0.5 border-t border-white/10 pt-2" aria-label="Sources">
              {state.sources.map((s) => {
                const label = (
                  <>
                    <span className="w-6 shrink-0 text-right tabular-nums text-white/50">{s.n}</span>
                    <span className="min-w-0 truncate">{s.title}</span>
                    <span className="min-w-0 truncate text-white/50">{s.detail}</span>
                  </>
                );
                const row = "flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-xs";
                return (
                  <li key={s.n}>
                    {s.open ? (
                      <button type="button" onClick={() => onOpen(s.open!)} title={`Open ${s.title}`} className={`${row} transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60`}>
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
