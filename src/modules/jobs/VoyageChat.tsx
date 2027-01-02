import type { ReactNode } from "react";
import { Briefcase, ClipboardCheck, FileText, Gauge, type LucideIcon } from "lucide-react";
import { BrowserAsk } from "@/components/BrowserAsk";
import { Markdown } from "@/components/Markdown";
import type { CardProps } from "@/components/cards/card";
import { Button } from "@/components/ui/button";
import { CHAT_LINK_BUTTON, ChatPanel, Question } from "@/modules/chat/ChatPanel";
import { StepList } from "@/modules/chat/StepList";
import type { AskTurn } from "@/modules/observatory/aiAsk";
import { VOYAGE_CHATS } from "@/modules/observatory/askChats";
import { useVoyageChat, voyageChat } from "./chatStore";
import { PROSE } from "./ui";

const TYPED: { command: string; label: string; icon: LucideIcon }[] = [
  { command: "score", label: "Score", icon: Gauge },
  { command: "tailor", label: "Tailor resume", icon: FileText },
  { command: "apply", label: "Apply", icon: ClipboardCheck },
];

function Turn({ turn, onOpen }: { turn: AskTurn; onOpen: (key: string) => void }) {
  if (turn.role === "user") return <Question turn={turn} />;
  return (
    <div className="space-y-2">
      {turn.steps && <StepList steps={turn.steps} />}
      <div className={PROSE}>
        <Markdown>{turn.text}</Markdown>
      </div>
      {turn.truncated && <p className="text-xs text-amber-400">This answer stopped before the end.</p>}
      {!!turn.sources?.length && (
        <ul aria-label="Cards of this answer" className="space-y-1">
          {turn.sources.map((s) => (
            <li key={s.key}>
              <button type="button" onClick={() => onOpen(s.key)} className={CHAT_LINK_BUTTON}>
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
  const state = useVoyageChat();
  const { chat, quote } = state;
  return (
    <ChatPanel
      w={w}
      h={h}
      label="Chat about your job hunt"
      folder={folder}
      scope={VOYAGE_CHATS}
      store={voyageChat}
      state={state}
      canAsk={ready}
      onSend={(onSaved) => void voyageChat.send({ folder, onRan, onSaved })}
      renderTurn={(t, i) => <Turn key={`${chat.id} ${i}`} turn={t} onOpen={onOpen} />}
      renderLive={(live) => (
        <div className="space-y-2">
          <StepList live steps={live.steps} />
          {live.text ? (
            <div className={PROSE}>
              <Markdown>{live.text}</Markdown>
            </div>
          ) : (
            <p role="status" className="text-shimmer text-xs">
              {live.step}
            </p>
          )}
          <BrowserAsk chat={chat.id} />
        </div>
      )}
      box={{
        label: "Ask about your job hunt",
        maxLength: 50_000,
        placeholder: quote ? "Ask about this posting" : chat.turns.length ? "Ask a follow-up" : "Ask, paste a posting, type /search with a keyword, or tell it something about you",
        className: "max-h-60",
      }}
      stopLabel="Stop"
      caretToEnd
      commands={
        settings.commands !== false && (
          <div className="flex flex-wrap gap-2">
            {TYPED.map(({ command, label, icon: Icon }) => (
              <Button key={command} type="button" size="sm" variant="outline" aria-label={`Type the ${label} command`} onClick={() => voyageChat.type(command)}>
                <Icon aria-hidden /> {label}
              </Button>
            ))}
          </div>
        )
      }
    >
      {setup}
    </ChatPanel>
  );
}
