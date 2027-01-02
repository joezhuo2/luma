import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, m } from "framer-motion";
import { History, MessagesSquare, Send, Square, SquarePen, X } from "lucide-react";
import { AttachButton, ChatImages, DropHint } from "@/components/ChatImages";
import { CardFrame } from "@/components/cards/CardFrame";
import { MicButton } from "@/components/MicButton";
import { IconButton } from "@/components/ui/icon-button";
import { Textarea } from "@/components/ui/textarea";
import { ONLY_IMAGES, useChatImages } from "@/lib/ai/chatImages";
import type { CardSize } from "@/lib/cards/cardLayout";
import { stickBottom } from "@/lib/motion/stickBottom";
import type { AskTurn } from "@/modules/observatory/aiAsk";
import { isOnSite, listChats, loadChat, type AskChat } from "@/modules/observatory/askChats";
import { chatsKey, PastChats } from "@/modules/observatory/PastChats";
import { splitQuote } from "@/modules/observatory/quote";
import type { ChatState, createChatBox } from "./chatBox";

const EASE = { duration: 0.2, ease: [0.22, 1, 0.36, 1] } as const;
const ROW = "flex items-end gap-2";
export const CHAT_LINK = "flex w-full min-w-0 items-center gap-2 rounded-lg border border-border/50 bg-background/20 px-3 py-2 text-left text-xs";
export const CHAT_LINK_BUTTON = `${CHAT_LINK} transition-colors hover:border-primary/50 hover:bg-primary/10 active:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60`;

export function Question({ turn }: { turn: AskTurn }) {
  const { quote, text } = splitQuote(turn.text);
  return (
    <div className="ml-auto w-fit max-w-[85%] space-y-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
      {quote && <blockquote className="line-clamp-3 whitespace-pre-wrap break-words border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">{quote}</blockquote>}
      {!!turn.images?.length && <ChatImages paths={turn.images} />}
      {!(turn.images?.length && text === ONLY_IMAGES) && <p className="whitespace-pre-wrap break-words">{text}</p>}
    </div>
  );
}

interface Props<Live> extends CardSize {
  label: string;
  folder: string;
  scope: string;
  site?: AskChat["site"];
  store: ReturnType<typeof createChatBox>["actions"] & { show: (chat: AskChat) => void };
  state: ChatState<Live>;
  canAsk: boolean;
  onSend: (onSaved: () => void) => void;
  renderTurn: (turn: AskTurn, index: number) => ReactNode;
  renderLive: (live: Live) => ReactNode;
  box: { label: string; placeholder: string; maxLength: number; className?: string };
  stopLabel: string;
  /** A row of buttons under the box. */
  commands?: ReactNode;
  /** Where the cursor goes when the page sends something to the box. */
  caretToEnd?: boolean;
  children?: ReactNode;
}

export function ChatPanel<Live extends { chat: string }>({ w, h, label, folder, scope, site, store, state, canAsk, onSend, renderTurn, renderLive, box, stopLabel, commands, caretToEnd, children }: Props<Live>) {
  const client = useQueryClient();
  const { chat, live, draft, quote, images, focus } = state;
  const [past, setPast] = useState(false);
  const card = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [stick] = useState(() => stickBottom());
  const pics = useChatImages(folder, store);
  const answering = live?.chat === chat.id ? live : null;
  const { id, turns } = chat;

  useEffect(() => {
    const last = store.lastId();
    if (!last || store.get().chat.turns.length || store.get().live) return;
    const known = store.cached(last);
    if (known) return store.show(known);
    let gone = false;
    client
      .fetchQuery({ queryKey: chatsKey(scope, folder), queryFn: () => listChats(folder, scope) })
      .then(async (heads) => {
        const head = heads.find((h) => h.id === last && (!site || isOnSite(h, site)));
        const saved = head && (await loadChat(folder, scope, head));
        if (saved && !gone && store.lastId() === last && !store.get().chat.turns.length) store.show(saved);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [client, folder, scope, site, store]);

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
    const field = input.current;
    field?.focus({ preventScroll: true });
    if (caretToEnd) field?.setSelectionRange(field.value.length, field.value.length);
  }, [focus, seenFocus, caretToEnd]);

  const send = () => {
    if (canAsk && !pics.saving) onSend(() => void client.invalidateQueries({ queryKey: chatsKey(scope, folder) }));
  };

  const row = (
    <>
      <Textarea
        ref={input}
        aria-label={box.label}
        rows={2}
        maxLength={box.maxLength}
        value={draft}
        placeholder={box.placeholder}
        onChange={(e) => store.setDraft(e.target.value)}
        onPaste={pics.onPaste}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }}
        className={`${box.className ?? ""} min-h-[60px] flex-1 resize-none focus-visible:ring-inset focus-visible:ring-offset-0`}
      />
      <AttachButton picker={pics.picker} saving={pics.saving} onFiles={(files) => void pics.add(files)} />
      <MicButton onText={(said) => store.setDraft([store.get().draft.trim(), said.trim()].filter(Boolean).join(" "))} />
      {live ? (
        <IconButton icon={Square} label={stopLabel} onClick={store.stop} />
      ) : (
        <IconButton type="submit" icon={Send} label="Send to the chat" variant="default" disabled={!canAsk || pics.saving || (!draft.trim() && !images.length)} />
      )}
    </>
  );

  return (
    <section ref={card} aria-label={label} className="relative h-full" {...pics.drop}>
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
                store.start();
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
                <PastChats folder={folder} scope={scope} site={site} store={store} shown={id} onClose={() => setPast(false)} />
              </m.div>
            )}
          </AnimatePresence>
          {turns.length > 0 || answering ? (
            <div ref={log} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => stick.scrolled(e.currentTarget)} className="min-h-24 flex-1 space-y-4 overflow-y-auto overscroll-auto rounded-lg py-1 pr-2 scrollbar-thin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60" data-private>
              {turns.map(renderTurn)}
              {answering && renderLive(answering)}
            </div>
          ) : (
            <p className="m-auto text-sm text-muted-foreground">No messages yet</p>
          )}
          {quote && (
            <div className="flex items-start gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-muted-foreground">
              <p data-private className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap break-words">
                {quote}
              </p>
              <IconButton icon={X} label="Do not ask about this" variant="ghost" small onClick={store.detach} />
            </div>
          )}
          {images.length > 0 && <ChatImages paths={images} onRemove={pics.remove} />}
          <form
            className={commands === undefined ? ROW : "space-y-2"}
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {commands === undefined ? (
              row
            ) : (
              <>
                <div className={ROW}>{row}</div>
                {commands}
              </>
            )}
          </form>
          {children}
        </div>
      </CardFrame>
    </section>
  );
}
