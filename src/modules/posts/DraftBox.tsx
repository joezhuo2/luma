import { Loader2, Sparkles } from "lucide-react";
import { MicButton } from "@/components/MicButton";
import { IconButton } from "@/components/ui/icon-button";
import { Textarea } from "@/components/ui/textarea";
import { useAssistantAi } from "@/lib/assistantSettings";
import { AssistantHint, SectionTitle } from "@/modules/jobs/shared";
import { useStored } from "@/modules/jobs/stored";
import { PLATFORM_LABEL, type Platform } from "./model";
import { useDraftCount } from "./settings";

export function DraftBox({ platform, busy, onDraft }: { platform: Platform; busy: boolean; onDraft: (count: number, idea: string) => Promise<boolean> }) {
  const ai = useAssistantAi("signal");
  const [idea, setIdea] = useStored("luna-posts-idea", "");
  const count = useDraftCount();
  return (
    <section className="glass-card space-y-3 p-5">
      <SectionTitle>Draft a bunch</SectionTitle>
      <div className="flex items-start gap-2">
        <Textarea
          aria-label="Idea"
          rows={2}
          maxLength={4000}
          value={idea}
          placeholder="An idea to build on (optional). Without one, drafts come from your last 7 days on GitHub."
          onChange={(e) => setIdea(e.target.value)}
          className="min-h-[60px] flex-1"
        />
        <MicButton onText={(said) => setIdea((now) => [now.trim(), said.trim()].filter(Boolean).join(" "))} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {ai ? <p className="text-xs text-muted-foreground">Uses your commits, releases, results and lessons. You pick what goes out.</p> : <AssistantHint what="Drafting needs an AI." />}
        <IconButton
          icon={busy ? Loader2 : Sparkles}
          label={busy ? "Drafting..." : `Draft ${count} ${PLATFORM_LABEL[platform]} ${count === 1 ? "post" : "posts"}`}
          spinning={busy}
          variant="default"
          disabled={!ai || busy}
          onClick={() => {
            const used = idea;
            void onDraft(count, idea.trim()).then((ok) => ok && setIdea((now) => (now === used ? "" : now)));
          }}
        />
      </div>
    </section>
  );
}
