import { Download, RefreshCw } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { useAgentSkills, useUpdateSkills, type AgentSkill } from "@/lib/ai/ai";
import { errorText } from "@/lib/values";

const state = ({ version, own }: AgentSkill) => (own ? "Your own copy" : version ? `v${version}` : "Not installed");

function changed(before: AgentSkill[], after: AgentSkill[]): string {
  return after
    .filter((s) => state(s) !== state(before.find((b) => b.name === s.name) ?? s))
    .map((s) => `${s.name} is now ${state(s)}`)
    .join(", ");
}

export function SkillUpdates() {
  const { data: skills, error, isLoading } = useAgentSkills();
  const update = useUpdateSkills();
  const busy = update.isPending;
  const start = (replace: string | null) => {
    if (busy) return;
    update.mutate(replace, {
      onSuccess: (after) => {
        const what = changed(skills ?? [], after);
        toast.success(what ? "Skills updated" : "Your skills are up to date", { description: what || undefined });
      },
      onError: (err) => toast.error("Could not update the skills", { description: errorText(err) }),
    });
  };
  return (
    <div className="flex w-72 max-w-full items-start gap-2">
      <div className="min-w-0 flex-1">
        {isLoading ? (
          <SkeletonLines count={2} />
        ) : skills ? (
          <ul aria-label="Skills Claude follows" className="flex flex-col gap-1">
            {skills.map((s) => (
              <li key={s.name} className="flex min-h-8 items-center gap-2 rounded-md bg-white/5 px-2 text-xs">
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="shrink-0 text-muted-foreground">{state(s)}</span>
                {s.own && <IconButton icon={Download} label="Use the one from GitHub" hint="Your copy moves to .claude/skills-replaced. Until then, updates leave it alone." variant="ghost" className="h-6 w-6 shrink-0" aria-disabled={busy} onClick={() => start(s.name)} />}
              </li>
            ))}
          </ul>
        ) : (
          <p role="alert" className="text-xs text-destructive">
            The skills could not be read. {errorText(error)}
          </p>
        )}
      </div>
      <IconButton icon={RefreshCw} spinning={busy} label={busy ? "Updating the skills" : "Update skills"} aria-disabled={busy || isLoading} onClick={() => !isLoading && start(null)} />
    </div>
  );
}
