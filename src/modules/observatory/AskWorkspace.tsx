import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AiModelInput, AiProviderSelect } from "@/components/AiAreaFields";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AI_EFFORTS, CLAUDE_MODELS, contextWindow, useAiStatus, type AiStreamEvent, type AiUsage } from "@/lib/ai";
import { appUi } from "@/lib/appUi";
import { formatTokens } from "@/lib/harness/tokenLedger";
import { undoToast } from "@/lib/undo";
import { AiChat, type ChatRun } from "./AiChat";
import { askAboutChat, askScope, parseCitations, type AskAi, type AskScope, type AskSource } from "./aiAsk";
import { ChatRow } from "./ChatRow";
import { chatTitle, deleteChat, listChats, loadChat, newChat, saveChat, type AskChat, type ChatHead } from "./askChats";
import { AskDivider, useAskLayout } from "./AskDivider";
import { errorText } from "./errorText";
import { plural, type Course } from "./model";
import { enterPlace } from "./places";
import { useCourseResources } from "./resources/ingest";
import { useObservatoryAi, useObservatorySettings } from "./settings";
import { useCoursesTopics } from "./useObservatory";

const DEFAULT = "default";
const EFFORT_LABELS: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };
const PANEL = "glass-card min-h-0 min-w-0 overflow-y-auto overscroll-contain p-3";

const lastOpen = new Map<string, string>();

function openSource(s: AskSource) {
  if (s.topic) enterPlace({ section: "courses", code: s.code, tab: "Topics", topic: s.topic });
  else enterPlace({ section: "courses", code: s.code, tab: "Resources", pdf: s.pdf, spot: { page: s.page } });
  appUi.setObservatoryTarget({ here: true });
}

function AiConfigBar({ ai, onChange }: { ai: AskAi; onChange: (ai: AskAi) => void }) {
  const status = useAiStatus();
  const master = status.data?.[ai.provider].model;
  const efforts = ai.provider === "claude" ? AI_EFFORTS : AI_EFFORTS.filter((e) => e !== "xhigh" && e !== "max");
  const models = CLAUDE_MODELS.some((m) => m.id === ai.model) || !ai.model ? CLAUDE_MODELS : [...CLAUDE_MODELS, { id: ai.model, label: ai.model }];
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2" role="group" aria-label="AI for this chat">
      <AiProviderSelect value={ai.provider} withNone={false} onChange={(p) => p !== "none" && p !== ai.provider && onChange({ provider: p, model: "" })} label="Provider for this chat" />
      {ai.provider === "claude" ? (
        <Select value={ai.model || DEFAULT} onValueChange={(v) => onChange({ ...ai, model: v === DEFAULT ? "" : v })}>
          <SelectTrigger className="h-8 w-44" aria-label="Model for this chat">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT}>{master ? `Default (${CLAUDE_MODELS.find((m) => m.id === master)?.label ?? master})` : "Default model"}</SelectItem>
            {models.map((m) => (
              <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <AiModelInput provider={ai.provider} value={ai.model} onCommit={(model) => onChange({ ...ai, model })} label="Model for this chat" />
      )}
      <Select value={ai.effort ?? DEFAULT} onValueChange={(v) => onChange({ ...ai, effort: AI_EFFORTS.find((e) => e === v) })}>
        <SelectTrigger className="h-8 w-36" aria-label="Effort for this chat">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT}>Default effort</SelectItem>
          {efforts.map((e) => (
            <SelectItem key={e} value={e}>{EFFORT_LABELS[e]} effort</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Stats({ chat, model }: { chat: AskChat; model: string }) {
  const size = contextWindow(model);
  const pct = size ? Math.min(100, (chat.context / size) * 100) : null;
  return (
    <div className="space-y-2 text-xs">
      <h3 className="text-sm font-medium">Usage</h3>
      <p className="flex justify-between gap-2">
        <span className="text-muted-foreground">Tokens used</span>
        <span className="tabular-nums">{formatTokens(chat.usage.input)} in, {formatTokens(chat.usage.output)} out</span>
      </p>
      <p className="flex justify-between gap-2">
        <span className="text-muted-foreground">Context window</span>
        <span className="tabular-nums">{pct === null ? `${formatTokens(chat.context)} tokens` : `${pct > 0 && pct < 1 ? "<1" : Math.round(pct)}% of ${formatTokens(size!)}`}</span>
      </p>
      {pct !== null && <Progress value={pct} className="h-1" aria-label="Context window used" />}
    </div>
  );
}

export function AskWorkspace({ scopeId, courses, label }: { scopeId: string; courses: Course[]; label: string }) {
  const { folder, aiTopicMap } = useObservatorySettings();
  const defaults = useObservatoryAi();
  const status = useAiStatus();
  const queryClient = useQueryClient();
  const { layout, resize } = useAskLayout();
  const codes = courses.map((c) => c.code);
  const resources = useCourseResources(codes);
  const { topics } = useCoursesTopics(codes);
  const scope = useMemo<AskScope>(
    () => ({
      courses: courses.map((c) => ({ code: c.code, name: c.name })),
      topics,
      resources: resources.map((r) => ({ pdf: r.pdf, sidecar: r.sidecar, title: r.title || r.name, type: r.type, code: r.code })),
    }),
    [courses, topics, resources],
  );
  const { data: heads, error, isFetching } = useQuery({ queryKey: ["observatory-chats", folder, scopeId], queryFn: () => listChats(folder, scopeId) });
  const [chat, setChat] = useState<AskChat | null>(null);
  const [search, setSearch] = useState("");
  const chats = useRef(new Map<string, AskChat>());
  const main = useRef<HTMLElement>(null);
  const wanted = useRef<string | null>(null);

  const show = useCallback(
    (next: AskChat) => {
      chats.current.set(next.id, next);
      wanted.current = next.id;
      lastOpen.set(scopeId, next.id);
      setChat(next);
    },
    [scopeId],
  );

  const relist = () => queryClient.invalidateQueries({ queryKey: ["observatory-chats", folder, scopeId] });

  const read = async (head: ChatHead) => {
    const found = chats.current.get(head.id) ?? (await loadChat(folder, scopeId, head));
    if (!found) throw new Error("The saved chat could not be read");
    chats.current.set(head.id, chats.current.get(head.id) ?? found);
    return chats.current.get(head.id)!;
  };

  const patch = (id: string, fields: Partial<AskChat>, save = true) => {
    const old = chats.current.get(id);
    if (!old) return;
    const next = { ...old, ...fields };
    chats.current.set(id, next);
    setChat((shown) => (shown?.id === id ? next : shown));
    if (!save || !next.turns.length) return;
    saveChat(folder, next).then(relist, (err: unknown) => toast.error("Could not save the chat", { description: errorText(err) }));
  };

  const open = async (head: ChatHead) => {
    wanted.current = head.id;
    try {
      const found = await read(head);
      if (wanted.current === head.id) show(found);
    } catch (err) {
      toast.error("Could not open the chat", { description: errorText(err) });
      if (!chat) show(newChat(scopeId));
    }
  };

  const change = async (head: ChatHead, fields: Partial<AskChat>) => {
    try {
      await read(head);
      patch(head.id, fields);
    } catch (err) {
      toast.error("Could not update the chat", { description: errorText(err) });
    }
  };

  const remove = async (head: ChatHead) => {
    try {
      const undo = await deleteChat(head);
      chats.current.delete(head.id);
      if (chat?.id === head.id) show(newChat(scopeId, chat.ai));
      await relist();
      undoToast(`Deleted ${head.title}`, () => void undo().then(relist, (err: unknown) => toast.error("Could not restore the chat", { description: errorText(err) })));
    } catch (err) {
      toast.error("Could not delete the chat", { description: errorText(err) });
    }
  };

  useEffect(() => {
    if (wanted.current || isFetching) return;
    const last = heads?.find((h) => h.id === lastOpen.get(scopeId)) ?? [...(heads ?? [])].sort((a, b) => b.used - a.used)[0];
    if (last) void open(last);
    else show(newChat(scopeId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFetching]);

  const id = chat?.id;
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = main.current.scrollHeight;
  }, [id]);

  const refs = useMemo(() => {
    const byPdf = new Map<string, Map<number, AskSource>>();
    for (const t of chat?.turns ?? [])
      for (const s of t.sources ? parseCitations(t.text, t.sources).cited : [])
        if (s.pdf && s.page) byPdf.set(s.pdf, (byPdf.get(s.pdf) ?? new Map<number, AskSource>()).set(s.page, s));
    return byPdf;
  }, [chat?.turns]);

  const ai = chat?.ai ?? defaults;
  if (!ai) return <p className="text-sm text-muted-foreground">Pick an AI provider in Settings → The Observatory to ask about your files.</p>;
  if (!chat) return <div role="status" aria-label="Loading chats" className="glass-card p-4"><SkeletonLines count={4} /></div>;

  const model = ai.model || status.data?.[ai.provider].model || "";
  const files = chat.files.filter((f) => scope.resources.some((r) => r.pdf === f));
  const query = search.trim().toLowerCase();
  const shown = (heads ?? []).filter((h) => !query || h.title.toLowerCase().includes(query) || h.text.includes(query));
  const listed = [...scope.resources].sort((a, b) => Number(refs.has(b.pdf)) - Number(refs.has(a.pdf)));

  const spend = (u: AiUsage, context: boolean) => {
    const usage = chats.current.get(chat.id)?.usage ?? chat.usage;
    patch(chat.id, { usage: { input: usage.input + u.input, output: usage.output + u.output }, ...(context && { context: u.input + u.output }) }, false);
  };
  const metered = (onEvent: (e: AiStreamEvent) => void, context: boolean) => (e: AiStreamEvent) => {
    if (e.type === "usage") spend(e, context);
    onEvent(e);
  };
  const run: ChatRun = (turns, onEvent, onSources, signal, browser) =>
    askScope(scope, turns, metered(onEvent, true), onSources, signal, { ai, files, map: aiTopicMap, visuals: true, browser });
  const runSide: ChatRun = (turns, onEvent, _onSources, signal, browser) => askAboutChat(chats.current.get(chat.id)?.turns ?? chat.turns, turns, metered(onEvent, false), signal, ai, browser);

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-2 lg:flex-row lg:gap-0"
      style={{ "--ask-left": `${layout.left}px`, "--ask-right": `${layout.right}px`, "--ask-top": `${layout.side}%` } as React.CSSProperties}
    >
      <nav aria-label="Past chats" className={`${PANEL} max-h-48 shrink-0 space-y-2 lg:max-h-none lg:w-[var(--ask-left)]`}>
        <Button size="sm" variant="outline" className="w-full" onClick={() => show(newChat(scopeId, chat.ai))}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New chat
        </Button>
        <Input className="h-8 text-xs" aria-label="Search chats" placeholder="Search chats" value={search} onChange={(e) => setSearch(e.target.value)} />
        {shown.length ? (
          <ul className="space-y-1">
            {shown.map((h) => (
              <ChatRow
                key={h.id}
                head={h}
                active={h.id === chat.id}
                onOpen={() => void open(h)}
                onRename={(title) => void change(h, { title })}
                onPin={() => void change(h, { pinned: !h.pinned })}
                onDelete={() => void remove(h)}
              />
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">{error ? "Could not load the saved chats" : query ? "No chat matches" : "Chats you start are saved here."}</p>
        )}
      </nav>
      <AskDivider name="left" label="Resize the chat list" value={layout.left} perPixel={() => 1} onResize={resize} />

      <div className="flex min-h-[20rem] min-w-0 flex-1 flex-col lg:min-h-0">
        <section ref={main} aria-label="Chat" className={`${PANEL} flex-1`}>
          <AiChat
            key={chat.id}
            fill
            quotes={false}
            run={run}
            label={label}
            placeholder="What do you want to know?"
            finding
            onSource={openSource}
            initialTurns={chat.turns}
            onTurns={(turns) => patch(chat.id, { turns, title: chats.current.get(chat.id)?.title || chatTitle(turns), used: Date.now() })}
          >
            {!chat.turns.length && <p className="text-sm text-muted-foreground">The AI searches the text of your files, then answers with links to the pages it used. Highlight part of an answer to ask about it on the right.</p>}
          </AiChat>
        </section>
        <AiConfigBar ai={ai} onChange={(next) => patch(chat.id, { ai: next })} />
      </div>
      <AskDivider name="right" label="Resize the side panel" value={layout.right} perPixel={() => -1} onResize={resize} />

      <div className="flex min-h-0 shrink-0 flex-col gap-2 lg:w-[var(--ask-right)] lg:gap-0">
        <section aria-label="Usage and files" className={`${PANEL} space-y-4 lg:h-[var(--ask-top)]`}>
          <Stats chat={chat} model={model} />
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Files</h3>
              {files.length > 0 && <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => patch(chat.id, { files: [] })}>Use all</Button>}
            </div>
            <p className="text-muted-foreground">{files.length ? `The AI reads only the ${plural(files.length, "ticked file")}.` : "The AI can read every file. Tick some to limit it."}</p>
            <ul className="space-y-1.5">
              {listed.map((r) => (
                <li key={r.pdf}>
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-primary"
                      checked={files.includes(r.pdf)}
                      onChange={(e) => patch(chat.id, { files: e.target.checked ? [...files, r.pdf] : files.filter((f) => f !== r.pdf) })}
                    />
                    <span className="min-w-0 break-words" data-private>
                      {r.title}
                      {courses.length > 1 && <span className="text-muted-foreground"> · {r.code}</span>}
                    </span>
                  </label>
                  {refs.has(r.pdf) && (
                    <div className="flex flex-wrap gap-1 pl-5 pt-1">
                      {[...refs.get(r.pdf)!].sort((a, b) => a[0] - b[0]).map(([page, s]) => (
                        <button key={page} type="button" aria-label={`Open ${r.title}, page ${page}`} className="rounded border border-border/60 px-1.5 text-primary hover:bg-primary/10" onClick={() => openSource(s)}>
                          p. {page}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
        <AskDivider name="side" label="Resize the side chat" value={layout.side} perPixel={(el) => 100 / Math.max(1, el.parentElement?.clientHeight ?? 1)} onResize={resize} />
        <section aria-label="Ask about the answer" className={`${PANEL} min-h-[12rem] flex-1 lg:min-h-0`}>
          <AiChat
            key={chat.id}
            fill
            run={runSide}
            label="Ask about the answer"
            placeholder="Ask about something in the chat"
            quoteFrom={main}
            initialTurns={chat.side}
            onTurns={(side) => patch(chat.id, { side })}
          >
            <h3 className="text-sm font-medium">Ask about the answer</h3>
            {!chat.side.length && <p className="text-xs text-muted-foreground">Highlight part of the chat, then ask about just that here.</p>}
          </AiChat>
        </section>
      </div>
    </div>
  );
}
