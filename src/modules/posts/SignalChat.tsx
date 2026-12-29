import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, m } from "framer-motion";
import { Check, History, ListPlus, MessageSquareReply, PencilLine, Send, SquarePen, Square, StickyNote, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Markdown } from "@/components/Markdown";
import { MicButton } from "@/components/MicButton";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { Textarea } from "@/components/ui/textarea";
import { useAssistantAi } from "@/lib/assistantSettings";
import { stickBottom } from "@/lib/stickBottom";
import { undoToast } from "@/lib/undo";
import { AssistantHint, SectionTitle } from "@/modules/jobs/shared";
import { PROSE } from "@/modules/jobs/ui";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { deleteChat, listChats, loadChat, SIGNAL_CHATS, type AskChat, type ChatHead } from "@/modules/observatory/askChats";
import { ChatRow } from "@/modules/observatory/ChatRow";
import { errorText } from "@/modules/observatory/errorText";
import { splitQuote } from "@/modules/observatory/quote";
import { cardLabel, withoutCardText } from "./cards";
import type { Applied } from "./chatAi";
import { signalChat, useSignalChat, type LiveReply } from "./chatStore";
import type { Platform, Post } from "./model";
import { newRules } from "./rules";

const EASE = { duration: 0.2, ease: [0.22, 1, 0.36, 1] } as const;
const REF = "flex w-full min-w-0 items-center gap-2 rounded-lg border border-border/50 bg-background/20 px-3 py-2 text-left text-xs";
const ICONS: Record<string, LucideIcon> = { post: StickyNote, comment: MessageSquareReply, edit: PencilLine };

interface RefProps {
  cards: Post[];
  rules: string[];
  onOpen: (path: string) => void;
  onRule: (rule: string) => Promise<boolean>;
}

function Saved({ item, cards, rules, onOpen, onRule }: RefProps & { item: AskSource }) {
  const [busy, setBusy] = useState(false);
  if (item.code !== "rule") {
    const Icon = ICONS[item.code] ?? StickyNote;
    const card = item.code === "edit" ? undefined : cards.find((c) => c.path === item.key);
    return (
      <button type="button" onClick={() => onOpen(item.key)} className={`${REF} transition-colors hover:border-primary/50 hover:bg-primary/10 active:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60`}>
        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 truncate">{card ? cardLabel(card) : item.label}</span>
      </button>
    );
  }
  const known = newRules([item.key], rules).length === 0;
  return (
    <div className={REF}>
      <span className="min-w-0 flex-1 break-words">
        <span className="text-muted-foreground">Rule: </span>
        {item.label}
      </span>
      <IconButton
        icon={known ? Check : ListPlus}
        label={known ? "In your rules" : "Save this rule"}
        variant="ghost"
        className={known ? "text-primary" : ""}
        aria-disabled={known || busy}
        onClick={() => {
          if (known || busy) return;
          setBusy(true);
          void onRule(item.key).finally(() => setBusy(false));
        }}
      />
    </div>
  );
}

function Turn({ turn, made, ...refs }: RefProps & { turn: AskTurn; made: string }) {
  const { cards } = refs;
  const { text: shown, used } = useMemo(() => {
    const paths = new Set(made.split("\n"));
    return turn.role === "user" ? { text: turn.text, used: [] } : withoutCardText(turn.text, cards.filter((c) => paths.has(c.path)));
  }, [turn, made, cards]);
  if (turn.role === "user") {
    const { quote, text } = splitQuote(turn.text);
    return (
      <div className="ml-auto w-fit max-w-[85%] space-y-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
        {quote && <blockquote className="line-clamp-3 whitespace-pre-wrap break-words border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">{quote}</blockquote>}
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </div>
    );
  }
  const sources = turn.sources ?? [];
  const links: AskSource[] = [...sources, ...cards.filter((c) => used.includes(c.path) && !sources.some((s) => s.key === c.path)).map((c) => ({ key: c.path, code: c.kind, label: cardLabel(c) }))];
  return (
    <div className="space-y-2">
      {shown && (
        <div className={PROSE}>
          <Markdown>{shown}</Markdown>
        </div>
      )}
      {turn.truncated && <p className="text-xs text-amber-400">This answer stopped before the end.</p>}
      {links.length > 0 && (
        <ul aria-label="Cards of this answer" className="space-y-1">
          {links.map((s, i) => (
            <li key={`${s.key} ${i}`}>
              <Saved item={s} {...refs} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Live({ live }: { live: LiveReply }) {
  return (
    <div className="space-y-2">
      {live.text && (
        <div className={PROSE}>
          <Markdown>{live.text}</Markdown>
        </div>
      )}
      {(live.saving || live.writing || !live.text) && (
        <p role="status" className="text-shimmer text-xs">
          {live.saving ? "Writing it into your lists…" : live.writing ? "Writing the cards…" : (live.step ?? (live.thinking ? "Thinking…" : "Reading your posts…"))}
        </p>
      )}
    </div>
  );
}

function Past({ folder, shown, onClose }: { folder: string; shown: string; onClose: () => void }) {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const { data: heads, isLoading, error } = useQuery({ queryKey: ["signal-chats", folder], queryFn: () => listChats(folder, SIGNAL_CHATS) });
  const relist = () => client.invalidateQueries({ queryKey: ["signal-chats", folder] });
  const read = async (head: ChatHead): Promise<AskChat> => {
    const found = signalChat.cached(head.id) ?? (await loadChat(folder, SIGNAL_CHATS, head));
    if (!found) throw new Error("The saved chat could not be read");
    return found;
  };
  const tryTo = (failed: string, work: () => Promise<unknown>) => void work().catch((err: unknown) => toast.error(failed, { description: errorText(err) }));
  const change = (head: ChatHead, fields: Partial<AskChat>) => tryTo("Could not update the chat", async () => signalChat.patch(folder, await read(head), fields, () => void relist()));
  const remove = (head: ChatHead) =>
    tryTo("Could not delete the chat", async () => {
      const undo = await deleteChat(head);
      signalChat.forget(head.id);
      await relist();
      undoToast(`Deleted ${head.title}`, () => tryTo("Could not restore the chat", () => undo().then(relist)));
    });
  const query = search.trim().toLowerCase();
  const found = (heads ?? []).filter((h) => !query || h.title.toLowerCase().includes(query) || h.text.includes(query));
  return (
    <div className="space-y-2 rounded-lg border border-border/50 bg-background/20 p-3">
      <Input autoFocus className="h-8 text-xs" aria-label="Search chats" placeholder="Search chats" value={search} onChange={(e) => setSearch(e.target.value)} />
      {isLoading ? (
        <SkeletonLines count={3} />
      ) : error ? (
        <p role="alert" className="text-xs text-destructive">Your chats could not be read. {errorText(error)}</p>
      ) : found.length ? (
        <LazyList
          key={query}
          className="max-h-60 space-y-1"
          rows={found.map((h) => (
            <ChatRow
              key={h.id}
              head={h}
              active={h.id === shown}
              onOpen={() =>
                tryTo("Could not open the chat", async () => {
                  signalChat.show(await read(h));
                  onClose();
                })
              }
              onRename={(title) => change(h, { title })}
              onPin={() => change(h, { pinned: !h.pinned })}
              onDelete={() => remove(h)}
            />
          ))}
        />
      ) : (
        <p className="text-xs text-muted-foreground">{query ? "No chat has that in it." : "No saved chats yet."}</p>
      )}
    </div>
  );
}

interface Props extends RefProps {
  folder: string;
  guides: string[];
  platform: Platform;
  onApplied: (done: Applied) => Promise<void>;
  onRan: () => Promise<void>;
}

export function SignalChat({ folder, guides, platform, onApplied, onRan, ...refs }: Props) {
  const ai = useAssistantAi("signal");
  const client = useQueryClient();
  const { chat, live, draft, quote, focus } = useSignalChat();
  const [past, setPast] = useState(false);
  const card = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [stick] = useState(() => stickBottom());
  const answering = live?.chat === chat.id ? live : null;
  const { id, turns } = chat;
  const canAsk = !!ai || !!chat.session;
  const made = useMemo(() => {
    const paths = new Set<string>();
    return turns.map((t) => {
      t.sources?.forEach((s) => s.code !== "rule" && paths.add(s.key));
      return [...paths].join("\n");
    });
  }, [turns]);

  useEffect(() => {
    const last = signalChat.lastId();
    if (!last || signalChat.get().chat.turns.length || signalChat.get().live) return;
    const known = signalChat.cached(last);
    if (known) return signalChat.show(known);
    let gone = false;
    client
      .fetchQuery({ queryKey: ["signal-chats", folder], queryFn: () => listChats(folder, SIGNAL_CHATS) })
      .then(async (heads) => {
        const head = heads.find((h) => h.id === last);
        const saved = head && (await loadChat(folder, SIGNAL_CHATS, head));
        if (saved && !gone && signalChat.lastId() === last && !signalChat.get().chat.turns.length) signalChat.show(saved);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [client, folder]);

  useLayoutEffect(() => {
    stick.reset();
    if (log.current) stick.follow(log.current);
  }, [id, turns.length, stick]);

  useLayoutEffect(() => {
    if (answering && log.current) stick.follow(log.current);
  }, [answering, stick]);

  const [seenFocus] = useState(focus);
  useEffect(() => {
    if (focus === seenFocus) return;
    card.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    input.current?.focus({ preventScroll: true });
  }, [focus, seenFocus]);

  const send = () => {
    if (canAsk) void signalChat.send({ ai, folder, guides, platform, onApplied, onRan, onSaved: () => void client.invalidateQueries({ queryKey: ["signal-chats", folder] }) });
  };

  return (
    <section ref={card} aria-label="Chat about your posts" className="glass-card space-y-3 p-5">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <SectionTitle>Chat</SectionTitle>
        <div className="flex items-center gap-2">
          <IconButton icon={History} label="Past chats" variant="ghost" aria-expanded={past} className={past ? "bg-primary/15 text-primary" : ""} onClick={() => setPast((v) => !v)} />
          <IconButton
            icon={SquarePen}
            label="New chat"
            variant="ghost"
            disabled={!turns.length}
            onClick={() => {
              signalChat.start();
              setPast(false);
              input.current?.focus();
            }}
          />
        </div>
      </div>
      <AnimatePresence initial={false}>
        {past && (
          <m.div key="past" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={EASE} className="overflow-hidden">
            <Past folder={folder} shown={id} onClose={() => setPast(false)} />
          </m.div>
        )}
      </AnimatePresence>
      {(turns.length > 0 || answering) && (
        <div ref={log} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => stick.scrolled(e.currentTarget)} className="-mx-2 max-h-[28rem] space-y-4 overflow-y-auto overscroll-auto rounded-lg px-2 py-1 scrollbar-thin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60" data-private>
          {turns.map((t, i) => (
            <Turn key={`${id} ${i}`} turn={t} made={made[i]} {...refs} />
          ))}
          {answering && <Live live={answering} />}
        </div>
      )}
      {quote && (
        <div className="flex items-start gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-muted-foreground">
          <p className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap break-words">{quote}</p>
          <button type="button" aria-label="Do not ask about this" onClick={signalChat.detach} className="shrink-0 rounded p-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Textarea
          ref={input}
          aria-label="Ask about your posts"
          rows={2}
          maxLength={8000}
          value={draft}
          placeholder={quote ? "Ask about this" : turns.length ? "Ask a follow-up" : "Ask how your posts did, or for new posts, comments and responses"}
          onChange={(e) => signalChat.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
          className="min-h-[60px] flex-1 resize-none"
        />
        <MicButton onText={(said) => signalChat.setDraft([signalChat.get().draft.trim(), said.trim()].filter(Boolean).join(" "))} />
        {live ? (
          <IconButton icon={Square} label="Stop the answer" onClick={signalChat.stop} />
        ) : (
          <IconButton type="submit" icon={Send} label="Send to the chat" variant="default" disabled={!canAsk || !draft.trim()} />
        )}
      </form>
      {!canAsk && <AssistantHint what="The chat needs an AI." />}
    </section>
  );
}
