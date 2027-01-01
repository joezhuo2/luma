import { useEffect, useRef } from "react";
import { CircleAlert, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { browserDesk, useBrowserState, type BrowserState } from "@/lib/ai/claudeBrowser";

export function BrowserAskCard({ state: { ask, problem }, onAnswer }: { state: BrowserState; onAnswer: (id: string, allow: boolean) => void }) {
  const card = useRef<HTMLDivElement>(null);
  const id = ask?.id;
  useEffect(() => {
    if (id || problem) card.current?.scrollIntoView?.({ block: "nearest" });
  }, [id, problem]);

  if (!ask && !problem) return null;
  const Icon = ask ? Globe : CircleAlert;
  return (
    <div ref={card} role="group" aria-label="Browser request" className="flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-sm motion-safe:animate-in motion-safe:fade-in-0">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-2">
        <p role="alert" className="[overflow-wrap:anywhere]">
          {ask ? ask.title : problem}
        </p>
        {ask?.detail && <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap text-xs text-muted-foreground scrollbar-thin [overflow-wrap:anywhere]">{ask.detail}</pre>}
        {ask && (
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={() => onAnswer(ask.id, true)}>
              {ask.yes ?? "Allow"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onAnswer(ask.id, false)}>
              {ask.no ?? "Deny"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function BrowserAsk({ chat }: { chat: string }) {
  return <BrowserAskCard state={useBrowserState(chat)} onAnswer={browserDesk.answer} />;
}
