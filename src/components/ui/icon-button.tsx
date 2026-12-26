import { forwardRef } from "react";
import type { LucideIcon } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { cn } from "@/lib/utils";

export const GLASS_ICON_BUTTON = "glass-card-hover border-0 text-primary hover:text-primary-foreground hover:bg-primary hover:bg-none";

type Props = Omit<ButtonProps, "children" | "size"> & {
  icon: LucideIcon;
  label: string;
  hint?: string;
  spinning?: boolean;
};

export const IconButton = forwardRef<HTMLButtonElement, Props>(function IconButton({ icon: Icon, label, hint, spinning, className, variant = "outline", ...props }, ref) {
  return (
    <GlassTip label={label} hint={hint}>
      <Button
        ref={ref}
        type="button"
        size="icon"
        variant={variant}
        aria-label={label}
        className={cn("h-8 w-8 [&>svg]:transition-transform [&>svg]:[transition-duration:150ms] motion-safe:active:[&>svg]:scale-75 motion-safe:active:[&>svg]:-rotate-12", className)}
        {...props}
      >
        <Icon className={spinning ? "motion-safe:animate-spin" : undefined} aria-hidden="true" />
      </Button>
    </GlassTip>
  );
});
