import { useState } from "react";
import { Download, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/app/toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useCreateNote, vaultErrorCode } from "@/hooks/useVault";
import { useIsInstalled } from "@/lib/settings/installedModules";
import { exportPath, promptLabel, REFLECTION_PROMPTS, toMarkdown, type Reflection, type ReflectionPrompt } from "@/lib/orbit/orbitReview";
import { readStored, useStored } from "@/lib/data/stored";
import { HABIT_NOTES_KEY } from "@/modules/orbit/ReviewLists";
import { useFinishedMarkdown } from "@/modules/orbit/useFinished";
import { useStudyMarkdown, withSection } from "@/modules/orbit/useOrbitStudy";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";

function Reflect({ h, settings, review }: ReviewCardProps) {
  const [{ prompt, note }, setDraft] = useStored<{ prompt: ReflectionPrompt | null; note: string }>(
    `luna-orbit-reflection:${review.period.kind}-${review.period.key}`,
    { prompt: null, note: "" },
  );
  const [confirm, setConfirm] = useState(false);
  const create = useCreateNote();
  const study = useStudyMarkdown(review.period, useIsInstalled("observatory"));
  const finished = useFinishedMarkdown(review.period, review);
  const path = exportPath(review.period);
  const kind = review.period.kind;

  const write = (overwrite: boolean) => {
    const habitNote = readStored<Record<string, string>>(HABIT_NOTES_KEY, {})[`${kind}-${review.period.key}`] ?? "";
    const reflection: Reflection = { prompt, note, habitNote };
    create.mutate(
      { path, content: withSection(withSection(toMarkdown(review, reflection), finished.markdown), study.markdown), overwrite },
      {
        onSuccess: (res) => {
          setConfirm(false);
          toast.success(res.created ? "Review exported" : "Review replaced", { description: res.path });
        },
        onError: (err) => {
          if (!overwrite && vaultErrorCode(err) === "conflict") {
            setConfirm(true);
            return;
          }
          setConfirm(false);
          toast.error("Could not export the review", { description: err.message });
        },
      },
    );
  };

  return (
    <OrbitFrame icon={Sparkles}>
      <div className="flex min-h-full flex-col">
      <p className="text-xs text-muted-foreground mb-2">Optional. Pick a prompt, add a note, or skip both.</p>
      {settings.prompts !== false && <div className="flex flex-wrap gap-1.5 mb-2" role="radiogroup" aria-label="Reflection prompt">
        {REFLECTION_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={prompt === p}
            onClick={() => setDraft((cur) => ({ ...cur, prompt: cur.prompt === p ? null : p }))}
            className={`orbit-chip ${prompt === p ? "orbit-chip-on" : ""}`}
          >
            {promptLabel(p, kind)}
          </button>
        ))}
      </div>}
      <label className="sr-only" htmlFor="orbit-note">
        Reflection note
      </label>
      <textarea
        id="orbit-note"
        value={note}
        onChange={(e) => setDraft((cur) => ({ ...cur, note: e.target.value }))}
        rows={h > 1 ? 3 : 2}
        maxLength={2000}
        placeholder={prompt ? `${promptLabel(prompt, kind)}…` : "A small note…"}
        className="orbit-textarea flex-1 min-h-[72px]"
      />
      <Button size="sm" className="mt-3" onClick={() => write(false)} disabled={create.isPending || finished.loading}>
        {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
        Export to vault
      </Button>
      <GlassTip label={path} hint="Vault path" tone="orbit">
        <p className="mt-1.5 text-[11px] text-muted-foreground truncate">{path}</p>
      </GlassTip>
      </div>

      <AlertDialog open={confirm} onOpenChange={(open) => !create.isPending && setConfirm(open)}>
        <AlertDialogContent className="orbit-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the existing review?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="orbit-path">{path}</span> is already in your vault. Overwriting replaces the whole note, including anything you
              added to it in Obsidian.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="orbit-button-ghost" disabled={create.isPending}>
              Keep it
            </AlertDialogCancel>
            <AlertDialogAction
              className="orbit-button orbit-button-danger"
              disabled={create.isPending}
              onClick={(e) => {
                e.preventDefault();
                write(true);
              }}
            >
              {create.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </OrbitFrame>
  );
}

export const ReflectionCard = reviewCard(Reflect, { icon: Sparkles, finished: true, keyed: true });
export default ReflectionCard;
