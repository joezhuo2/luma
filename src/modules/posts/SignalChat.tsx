import type { SignalFolders } from "./folders";
import { useMemo, useState } from "react";
import { Check, Clapperboard, ListPlus, MessageSquareReply, PencilLine, StickyNote, type LucideIcon } from "lucide-react";
import { BrowserAsk } from "@/components/BrowserAsk";
import { Markdown } from "@/components/Markdown";
import { IconButton } from "@/components/ui/icon-button";
import { useTaskAi } from "@/lib/settings/taskAi";
import type { CardSize } from "@/lib/cards/cardLayout";
import { isDesktop } from "@/lib/native/platform";
import { StepList } from "@/modules/chat/StepList";
import { CHAT_LINK, CHAT_LINK_BUTTON, ChatPanel, Question } from "@/modules/chat/ChatPanel";
import { AssistantHint } from "@/modules/jobs/shared";
import { PROSE } from "@/modules/jobs/ui";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { SIGNAL_CHATS } from "@/modules/observatory/askChats";
import { cardLabel, withoutCardText } from "./answerCards";
import type { Applied } from "./chatAi";
import { signalChats, useSignalChat, type LiveReply } from "./chatStore";
import type { Platform, Post } from "./model";
import { INSTAGRAM, type Site } from "./reels/model";
import { newRules } from "./rules";

const ICONS: Record<string, LucideIcon> = { post: StickyNote, comment: MessageSquareReply, edit: PencilLine, reel: Clapperboard };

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
      <button type="button" onClick={() => onOpen(item.key)} className={CHAT_LINK_BUTTON}>
        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 truncate">{card ? cardLabel(card) : item.label}</span>
      </button>
    );
  }
  const known = newRules([item.key], rules).length === 0;
  return (
    <div className={CHAT_LINK}>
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
  if (turn.role === "user") return <Question turn={turn} />;
  const sources = turn.sources ?? [];
  const links: AskSource[] = [...sources, ...cards.filter((c) => used.includes(c.path) && !sources.some((s) => s.key === c.path)).map((c) => ({ key: c.path, code: c.kind, label: cardLabel(c) }))];
  return (
    <div className="space-y-2">
      {turn.steps && <StepList steps={turn.steps} />}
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
      <StepList live steps={live.steps} />
      {live.text && (
        <div className={PROSE}>
          <Markdown>{live.text}</Markdown>
        </div>
      )}
      {(live.saving || live.writing || !live.text) && (
        <p role="status" className="text-shimmer text-xs">
          {live.saving ? "Writing it into your lists…" : live.writing ? "Writing the cards…" : (live.step ?? live.doing ?? (live.steps.length ? "Thinking…" : "Reading your posts…"))}
        </p>
      )}
    </div>
  );
}

interface Props extends RefProps, CardSize {
  folders: SignalFolders;
  guides: Record<Platform, string[]>;
  platform: Site;
  onApplied: (done: Applied) => Promise<void>;
  onRan: () => Promise<void>;
}

export function SignalChat({ w, h, folders, guides, platform, onApplied, onRan, ...refs }: Props) {
  const ai = useTaskAi("signal-chat");
  const signalChat = signalChats[platform];
  const state = useSignalChat(platform);
  const { chat, quote } = state;
  const { id, turns } = chat;
  const onReels = platform === INSTAGRAM;
  const canAsk = onReels ? isDesktop() : !!ai || !!chat.session;
  const made = useMemo(() => {
    const paths = new Set<string>();
    return turns.map((t) => {
      t.sources?.forEach((s) => s.code !== "rule" && paths.add(s.key));
      return [...paths].join("\n");
    });
  }, [turns]);

  return (
    <ChatPanel
      key={platform}
      w={w}
      h={h}
      label="Chat about your posts"
      folder={folders.shared}
      scope={SIGNAL_CHATS}
      site={platform}
      store={signalChat}
      state={state}
      canAsk={canAsk}
      onSend={(onSaved) => void signalChat.send({ ai, folders, guides, onApplied, onRan, onSaved })}
      renderTurn={(t, i) => <Turn key={`${id} ${i}`} turn={t} made={made[i]} {...refs} />}
      renderLive={(live) => (
        <>
          <Live live={live} />
          <BrowserAsk chat={id} />
        </>
      )}
      box={{
        label: "Ask about your posts",
        maxLength: 8000,
        placeholder: quote ? "Ask about this" : turns.length ? "Ask a follow-up" : onReels ? "Ask how your reels did, or say which ideas to make" : "Ask how your posts did, or for new posts, comments and responses",
      }}
      stopLabel="Stop the answer"
    >
      {!canAsk && !onReels && <AssistantHint what="The chat needs an AI." />}
    </ChatPanel>
  );
}
