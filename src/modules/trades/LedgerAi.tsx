import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2, Sparkles, Square } from "lucide-react";
import { toast } from "sonner";
import { Markdown } from "@/components/Markdown";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { streamAi, type AskAiInput } from "@/lib/ai";
import { clipFeedback } from "@/lib/ledgerAi";
import { useLedgerAi } from "@/lib/ledgerSettings";
import { dateTime, shortDate } from "./format";
import { Empty } from "./shared";

const PAINT_MS = 60;
const PROSE = "prose prose-invert prose-sm max-w-none prose-headings:tracking-tight prose-headings:text-sm prose-a:text-primary";
export const ANALYSIS_KEY = "luna-ledger-ai-analysis";

interface Reply {
  text: string;
  thinking: string;
  truncated: boolean;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function useAiStream() {
  const [reply, setReply] = useState<Reply | null>(null);
  const [live, setLive] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const run = async (input: AskAiInput): Promise<string | null> => {
    const abort = new AbortController();
    ctl.current = abort;
    const out: Reply = { text: "", thinking: "", truncated: false };
    let timer = 0;
    const paint = () => {
      timer ||= window.setTimeout(() => {
        timer = 0;
        setReply({ ...out });
      }, PAINT_MS);
    };
    setReply(out);
    setLive(true);
    try {
      await streamAi(
        input,
        (e) => {
          if (e.type === "done") out.truncated = e.truncated;
          else if (e.type !== "usage") out[e.type] += e.text;
          paint();
        },
        abort.signal,
      );
      if (!out.text.trim()) throw new Error("The AI reply was empty");
      const done = { ...out, text: out.text.trim() };
      setReply(done);
      return done.text;
    } catch (err) {
      if (abort.signal.aborted) {
        setReply(out.text.trim() ? { ...out } : null);
        return null;
      }
      setReply(null);
      toast.error("Could not ask the AI", { description: errorText(err) });
      return null;
    } finally {
      window.clearTimeout(timer);
      if (ctl.current === abort) {
        ctl.current = null;
        setLive(false);
      }
    }
  };

  const stop = () => ctl.current?.abort();
  const clear = () => setReply(null);
  return { reply, live, run, stop, clear };
}

function ReplyView({ reply, live, label }: { reply: Reply; live: boolean; label: string }) {
  const thinkingNow = live && !reply.text;
  return (
    <div className="space-y-2" role="status" aria-label={label} aria-busy={live}>
      {reply.thinking ? (
        <details open={thinkingNow} className="rounded-md border border-border/60 px-3 py-2 text-xs text-muted-foreground">
          <summary className={`cursor-pointer select-none ${thinkingNow ? "motion-safe:animate-pulse" : ""}`}>Thinking</summary>
          <p className="mt-2 whitespace-pre-wrap">{reply.thinking}</p>
        </details>
      ) : (
        thinkingNow && <p className="text-xs text-muted-foreground motion-safe:animate-pulse">Thinking…</p>
      )}
      {reply.text && (
        <div data-private className={PROSE}>
          <Markdown>{reply.text}</Markdown>
          {live && <span aria-hidden="true" className="inline-block h-4 w-1.5 rounded-sm bg-foreground/70 motion-safe:animate-pulse" />}
        </div>
      )}
      {reply.truncated && <p className="text-xs text-amber-300">The reply hit the length limit and was cut off.</p>}
    </div>
  );
}

const offText = (what: string) => `${what} is off. Pick an AI provider in Settings → The Ledger to turn it on.`;

export function AiOffHint({ what }: { what: string }) {
  return <p className="text-[11px] text-muted-foreground">{offText(what)}</p>;
}

function AskButton({ live, onAsk, onStop, children }: { live: boolean; onAsk: () => void; onStop: () => void; children: string }) {
  return live ? (
    <IconButton icon={Square} label="Stop" variant="ghost" onClick={onStop} />
  ) : (
    <Button type="button" size="sm" variant="outline" onClick={onAsk}>
      <Sparkles className="h-3.5 w-3.5 mr-1" /> {children}
    </Button>
  );
}

export function TradeFeedback({
  build,
  saved,
  savedAt,
  onSave,
  saveLabel = "Save to journal",
}: {
  build: (ai: { provider: AskAiInput["provider"]; model: string }) => AskAiInput | null;
  saved?: string;
  savedAt?: string;
  onSave: (text: string | null) => Promise<boolean>;
  saveLabel?: string;
}) {
  const ai = useLedgerAi();
  const stream = useAiStream();
  const [saving, setSaving] = useState(false);

  const ask = () => {
    if (!ai) return;
    const input = build(ai);
    if (input) void stream.run(input);
  };
  const save = async (text: string | null) => {
    setSaving(true);
    const ok = await onSave(text === null ? null : clipFeedback(text));
    setSaving(false);
    if (ok && text !== null) stream.clear();
  };

  if (!ai && !saved) return <AiOffHint what="AI feedback" />;
  return (
    <section className="space-y-2" aria-label="AI feedback">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xs text-muted-foreground uppercase tracking-widest">AI feedback</h3>
        {ai && (
          <span className="ml-auto">
            <AskButton live={stream.live} onAsk={ask} onStop={stream.stop}>
              AI feedback
            </AskButton>
          </span>
        )}
      </div>
      {stream.reply ? (
        <div className="space-y-2 rounded-lg border border-border/60 p-3">
          <ReplyView reply={stream.reply} live={stream.live} label="AI feedback reply" />
          {!stream.live && stream.reply.text && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={stream.clear}>
                Discard
              </Button>
              <Button type="button" size="sm" disabled={saving} onClick={() => void save(stream.reply!.text)}>
                {saving && <Loader2 className="animate-spin" aria-hidden />} {saveLabel}
              </Button>
            </div>
          )}
        </div>
      ) : null}
      {saved && (
        <details className="rounded-lg border border-dashed border-border/60 px-3 py-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">Saved AI feedback{savedAt ? ` · ${shortDate(savedAt)}` : ""}</summary>
          <div data-private className={`${PROSE} pt-2`}>
            <Markdown>{saved}</Markdown>
          </div>
          <div className="flex justify-end">
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void save(null)}>
              Remove
            </Button>
          </div>
        </details>
      )}
    </section>
  );
}

function readAnalysis(): { text: string; at: string } | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(ANALYSIS_KEY) ?? "null");
    const r = raw as { text?: unknown; at?: unknown } | null;
    return r && typeof r.text === "string" && typeof r.at === "string" ? { text: r.text, at: r.at } : null;
  } catch {
    return null;
  }
}

let analysis = readAnalysis();
const analysisListeners = new Set<() => void>();
const subscribeAnalysis = (listener: () => void) => {
  if (!analysisListeners.size) analysis = readAnalysis();
  analysisListeners.add(listener);
  return () => {
    analysisListeners.delete(listener);
  };
};

export function shareAnalysis(value: { text: string; at: string }) {
  analysis = value;
  analysisListeners.forEach((l) => l());
  try {
    localStorage.setItem(ANALYSIS_KEY, JSON.stringify(value));
  } catch {
    return;
  }
}

export function useJournalAnalysis() {
  const stream = useAiStream();
  const last = useSyncExternalStore(subscribeAnalysis, () => analysis);
  return { stream, last };
}

export function JournalAnalysis({ build, count, state }: { build: (ai: { provider: AskAiInput["provider"]; model: string }) => AskAiInput; count: number; state: ReturnType<typeof useJournalAnalysis> }) {
  const ai = useLedgerAi();
  const { stream, last } = state;

  const ask = async () => {
    if (!ai) return;
    const text = await stream.run(build(ai));
    if (!text) return;
    const next = { text: clipFeedback(text), at: new Date().toISOString() };
    shareAnalysis(next);
    stream.clear();
  };

  if (!ai && !last) return <Empty>{offText("AI journal analysis")}</Empty>;
  return (
    <section aria-label="AI journal analysis" className="p-3 space-y-2 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-muted-foreground">
          {last && !stream.reply ? `Last run ${dateTime(last.at)}. ` : ""}
          {ai ? `Sends the stats, up to 50 recent closed trades in this view (${count} here) and trades not taken.` : ""}
        </span>
        {ai && (
          <span className="ml-auto">
            <AskButton live={stream.live} onAsk={() => void ask()} onStop={stream.stop}>
              Analyze my journal
            </AskButton>
          </span>
        )}
      </div>
      {stream.reply ? (
        <ReplyView reply={stream.reply} live={stream.live} label="AI journal analysis reply" />
      ) : (
        last && (
          <div data-private className={PROSE}>
            <Markdown>{last.text}</Markdown>
          </div>
        )
      )}
    </section>
  );
}
