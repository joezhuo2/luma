import { Loader2, Sparkles } from "lucide-react";
import { MicButton } from "@/components/MicButton";
import { IconButton } from "@/components/ui/icon-button";
import { PillTabs } from "@/components/ui/pill-tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAssistantAi } from "@/lib/assistantSettings";
import { AssistantHint, SectionTitle } from "@/modules/jobs/shared";
import { useStored } from "@/modules/jobs/stored";
import { DRAFTS } from "./postsAi";
import { PLATFORM_LABEL, PLATFORMS, type Platform } from "./model";

export function DraftBox({ busy, onDraft }: { busy: boolean; onDraft: (platform: Platform, idea: string) => Promise<boolean> }) {
  const ai = useAssistantAi();
  const [idea, setIdea] = useStored("luma-posts-idea", "");
  const [platform, setPlatform] = useStored<Platform>("luma-posts-platform", "x");
  return (
    <section className="glass-card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>Draft a bunch</SectionTitle>
        <PillTabs<Platform> radio label="Platform" pillId="signal-platform-pill" value={platform} onChange={setPlatform} items={PLATFORMS.map((p) => ({ id: p, label: PLATFORM_LABEL[p] }))} />
      </div>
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
          label={busy ? "Drafting..." : `Draft ${DRAFTS} posts`}
          spinning={busy}
          variant="default"
          disabled={!ai || busy}
          onClick={() => {
            const used = idea;
            void onDraft(platform, idea.trim()).then((ok) => ok && setIdea((now) => (now === used ? "" : now)));
          }}
        />
      </div>
    </section>
  );
}
