import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, m } from "framer-motion";
import { Briefcase, ClipboardCheck, FileText, Gauge, History, MessagesSquare, Send, SquarePen, Square, X, type LucideIcon } from "lucide-react";
import { AttachButton, ChatImages, DropHint } from "@/components/ChatImages";
import { BrowserAsk } from "@/components/BrowserAsk";
import { Markdown } from "@/components/Markdown";
import type { CardProps } from "@/components/cards/card";
import { CardFrame } from "@/components/cards/CardFrame";
import { MicButton } from "@/components/MicButton";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Textarea } from "@/components/ui/textarea";
import { ONLY_IMAGES, useChatImages } from "@/lib/chatImages";
import { stickBottom } from "@/lib/stickBottom";
import type { AskTurn } from "@/modules/observatory/aiAsk";
import { listChats, loadChat, VOYAGE_CHATS } from "@/modules/observatory/askChats";
import { chatsKey, PastChats } from "@/modules/observatory/PastChats";
import { splitQuote } from "@/modules/observatory/quote";
import { useVoyageChat, voyageChat } from "./chatStore";
import { PROSE } from "./ui";

const EASE = { duration: 0.2, ease: [0.22, 1, 0.36, 1] } as const;
const LINK = "flex w-full min-w-0 items-center gap-2 rounded-lg border border-border/50 bg-background/20 px-3 py-2 text-left text-xs transition-colors hover:border-primary/50 hover:bg-primary/10 active:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";
const TYPED: { command: string; label: string; icon: LucideIcon }[] = [
  { command: "score", label: "Score", icon: Gauge },
  { command: "tailor", label: "Tailor resume", icon: FileText },
  { command: "apply", label: "Apply", icon: ClipboardCheck },
];

function Turn({ turn, onOpen }: { turn: AskTurn; onOpen: (key: string) => void }) {
  if (turn.role === "user") {
    const { quote, text } = splitQuote(turn.text);
    return (
      <div className="ml-auto w-fit max-w-[85%] space-y-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
        {quote && <blockquote className="line-clamp-3 whitespace-pre-wrap break-words border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">{quote}</blockquote>}
        {!!turn.images?.length && <ChatImages paths={turn.images} />}
        {!(turn.images?.length && text === ONLY_IMAGES) && <p className="whitespace-pre-wrap break-words">{text}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className={PROSE}>
        <Markdown>{turn.text}</Markdown>
      </div>
      {turn.truncated && <p className="text-xs text-amber-400">This answer stopped before the end.</p>}
      {!!turn.sources?.length && (
        <ul aria-label="Cards of this answer" className="space-y-1">
          {turn.sources.map((s) => (
            <li key={s.key}>
              <button type="button" onClick={() => onOpen(s.key)} className={LINK}>
                <Briefcase className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 truncate">{s.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function VoyageChat({ w, h, settings, folder, ready, setup, onRan, onOpen }: CardProps & { folder: string; ready: boolean; setup: ReactNode; onRan: () => Promise<unknown>; onOpen: (key: string) => void }) {
  const client = useQueryClient();
  const { chat, live, draft, quote, images, focus } = useVoyageChat();
  const [past, setPast] = useState(false);
  const card = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [stick] = useState(() => stickBottom());
  const pics = useChatImages(folder, voyageChat);
  const answering = live?.chat === chat.id ? live : null;
  const { id, turns } = chat;

  useEffect(() => {
    const last = voyageChat.lastId();
    if (!last || voyageChat.get().chat.turns.length || voyageChat.get().live) return;
    const known = voyageChat.cached(last);
    if (known) return voyageChat.show(known);
    let gone = false;
    client
      .fetchQuery({ queryKey: chatsKey(VOYAGE_CHATS, folder), queryFn: () => listChats(folder, VOYAGE_CHATS) })
      .then(async (heads) => {
        const head = heads.find((h) => h.id === last);
        const saved = head && (await loadChat(folder, VOYAGE_CHATS, head));
        if (saved && !gone && voyageChat.lastId() === last && !voyageChat.get().chat.turns.length) voyageChat.show(saved);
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

  useLayoutEffect(() => {
    if (log.current) stick.follow(log.current);
  }, [w, h, stick]);

  const [seenFocus] = useState(focus);
  useEffect(() => {
    if (focus === seenFocus) return;
    card.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    const box = input.current;
    box?.focus({ preventScroll: true });
    box?.setSelectionRange(box.value.length, box.value.length);
  }, [focus, seenFocus]);

  const send = () => {
    if (ready && !pics.saving) void voyageChat.send({ folder, onRan, onSaved: () => void client.invalidateQueries({ queryKey: chatsKey(VOYAGE_CHATS, folder) }) });
  };

  return (
    <section ref={card} aria-label="Chat about your job hunt" className="relative h-full" {...pics.drop}>
      <DropHint over={pics.over} />
      <CardFrame
        icon={MessagesSquare}
        actions={
          <>
            <IconButton icon={History} label="Past chats" variant="ghost" aria-expanded={past} className={past ? "bg-primary/15 text-primary" : ""} onClick={() => setPast((v) => !v)} />
            <IconButton
              icon={SquarePen}
              label="New chat"
              variant="ghost"
              disabled={!turns.length}
              onClick={() => {
                voyageChat.start();
                setPast(false);
                input.current?.focus();
              }}
            />
          </>
        }
      >
        <div data-no-drag className="flex h-full flex-col gap-3">
          <AnimatePresence initial={false}>
            {past && (
              <m.div key="past" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={EASE} className="shrink-0 overflow-hidden">
                <PastChats folder={folder} scope={VOYAGE_CHATS} store={voyageChat} shown={id} onClose={() => setPast(false)} />
              </m.div>
            )}
          </AnimatePresence>
          {turns.length > 0 || answering ? (
            <div ref={log} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => stick.scrolled(e.currentTarget)} className="min-h-24 flex-1 space-y-4 overflow-y-auto overscroll-auto rounded-lg py-1 pr-2 scrollbar-thin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60" data-private>
              {turns.map((t, i) => (
                <Turn key={`${id} ${i}`} turn={t} onOpen={onOpen} />
              ))}
              {answering && (
                <div className="space-y-2">
                  {answering.text && (
                    <div className={PROSE}>
                      <Markdown>{answering.text}</Markdown>
                    </div>
                  )}
                  {!answering.text && (
                    <p role="status" className="text-shimmer text-xs">
                      {answering.step}
                    </p>
                  )}
                  <BrowserAsk chat={id} />
                </div>
              )}
            </div>
          ) : (
            <p className="m-auto text-sm text-muted-foreground">No messages yet</p>
          )}
          {quote && (
            <div className="flex items-start gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-muted-foreground">
              <p data-private className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap break-words">
                {quote}
              </p>
              <button type="button" aria-label="Do not ask about this" onClick={voyageChat.detach} className="shrink-0 rounded p-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          )}
          {images.length > 0 && <ChatImages paths={images} onRemove={pics.remove} />}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <div className="flex items-end gap-2">
              <Textarea
                ref={input}
                aria-label="Ask about your job hunt"
                rows={2}
                maxLength={50_000}
                value={draft}
                placeholder={quote ? "Ask about this posting" : turns.length ? "Ask a follow-up" : "Ask, paste a posting, type /search with a keyword, or tell it something about you"}
                onChange={(e) => voyageChat.setDraft(e.target.value)}
                onPaste={pics.onPaste}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  send();
                }}
                className="max-h-60 min-h-[60px] flex-1 resize-none focus-visible:ring-inset focus-visible:ring-offset-0"
              />
              <AttachButton picker={pics.picker} saving={pics.saving} onFiles={(files) => void pics.add(files)} />
              <MicButton onText={(said) => voyageChat.setDraft([voyageChat.get().draft.trim(), said.trim()].filter(Boolean).join(" "))} />
              {live ? <IconButton icon={Square} label="Stop" onClick={voyageChat.stop} /> : <IconButton type="submit" icon={Send} label="Send to the chat" variant="default" disabled={!ready || pics.saving || (!draft.trim() && !images.length)} />}
            </div>
            {settings.commands !== false && (
              <div className="flex flex-wrap gap-2">
                {TYPED.map(({ command, label, icon: Icon }) => (
                  <Button key={command} type="button" size="sm" variant="outline" aria-label={`Type the ${label} command`} onClick={() => voyageChat.type(command)}>
                    <Icon aria-hidden /> {label}
                  </Button>
                ))}
              </div>
            )}
          </form>
          {setup}
        </div>
      </CardFrame>
    </section>
  );
}
