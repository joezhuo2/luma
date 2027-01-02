import { toast } from "@/lib/app/toast";
import { Loader2, Mic, Square } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { VOICE_LABEL, useVoice } from "@/lib/ai/voice";
import { cn } from "@/lib/utils";

/** Records speech and hands back the text, written out on this computer. */
export function MicButton({ onText, className, disabled }: { onText: (text: string) => void; className?: string; disabled?: boolean }) {
  const { phase, toggle } = useVoice(onText, (message) => toast.error("Could not write that down", { description: message }));
  const working = phase === "starting" || phase === "writing";
  return (
    <IconButton
      icon={working ? Loader2 : phase === "listening" ? Square : Mic}
      label={VOICE_LABEL[phase]}
      variant="ghost"
      disabled={disabled}
      aria-pressed={phase === "listening"}
      className={cn(working && "motion-safe:[&_svg]:animate-spin", phase === "listening" && "aria-pressed:bg-destructive/20 aria-pressed:text-destructive [&_svg]:fill-current", className)}
      onClick={toggle}
    />
  );
}
