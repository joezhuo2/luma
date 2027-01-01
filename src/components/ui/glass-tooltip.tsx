import type { CSSProperties, ReactNode } from "react";
import { TooltipPortal } from "@radix-ui/react-tooltip";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type GlassTipTone = "indigo" | "emerald" | "amethyst" | "orbit" | "portal";

/**
 * Written out in full so Tailwind's content scan keeps the rules in
 * src/theme.css: a class built with a template string is purged.
 */
const TONE_CLASS: Record<GlassTipTone, string> = {
  indigo: "glass-tooltip-indigo",
  emerald: "glass-tooltip-emerald",
  amethyst: "glass-tooltip-amethyst",
  orbit: "glass-tooltip-orbit",
  portal: "glass-tooltip-portal",
};

/**
 * A small glass card with a gradient border, used in place of the browser's
 * `title` tooltip. `colors` overrides the tone's two gradient stops, for
 * widgets whose palette the user picks (the Nebula's).
 *
 * The card renders into <body>. Inline, it sat inside its widget's stacking
 * context (backdrop-filter, isolation), so any widget later in the grid
 * painted over whatever part of it stuck out.
 */
export function GlassTip({
  label,
  hint,
  tone = "indigo",
  colors,
  side = "top",
  detail,
  open,
  children,
}: {
  label: string;
  hint?: string;
  /** Extra content under the label, such as a short list. */
  detail?: ReactNode;
  tone?: GlassTipTone;
  colors?: [string, string];
  side?: "top" | "bottom" | "left" | "right";
  open?: boolean;
  children: ReactNode;
}) {
  const style = colors ? ({ "--tip-a": colors[0], "--tip-b": colors[1] } as CSSProperties) : undefined;
  return (
    <Tooltip delayDuration={250} open={open}>
      <TooltipTrigger asChild onFocus={(e) => !e.target.matches(":focus-visible") && e.preventDefault()}>{children}</TooltipTrigger>
      <TooltipPortal>
        <TooltipContent side={side} sideOffset={8} collisionPadding={8} className={`glass-tooltip ${TONE_CLASS[tone]}`} style={style}>
          <span className="glass-tooltip-label">{label}</span>
          {detail}
          {hint && <span className="glass-tooltip-hint">{hint}</span>}
        </TooltipContent>
      </TooltipPortal>
    </Tooltip>
  );
}
