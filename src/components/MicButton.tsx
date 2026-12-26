import { toast } from "sonner";
import { Loader2, Mic, Square } from "lucide-react";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { VOICE_LABEL, useVoice } from "@/lib/voice";
import { cn } from "@/lib/utils";

/** Records speech and hands back the text, written out on this computer. */
export function MicButton({ onText, className, disabled }: { onText: (text: string) => void; className?: string; disabled?: boolean }) {
  const { phase, toggle } = useVoice(onText, (message) => toast.error("Could not write that down", { description: message }));
  const Icon = phase === "off" ? Mic : phase === "listening" ? Square : Loader2;
  return (
    <GlassTip label={VOICE_LABEL[phase]}>
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-label={VOICE_LABEL[phase]}
        aria-pressed={phase === "listening"}
        className={cn(
          "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
          phase === "listening" && "bg-red-500/20 text-red-300 hover:bg-red-500/30 hover:text-red-200",
          className,
        )}
      >
        <Icon className={cn("h-4 w-4", (phase === "starting" || phase === "writing") && "animate-spin", phase === "listening" && "fill-current")} aria-hidden="true" />
      </button>
    </GlassTip>
  );
}
