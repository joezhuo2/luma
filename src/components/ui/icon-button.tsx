import { forwardRef, useEffect, useRef, useState, type ComponentProps, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { Check, Loader2, RefreshCw, RotateCw, type LucideIcon } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { cn } from "@/lib/utils";

const DONE_MS = 1200;
const WAIT_MS = 120;
const TURNS = new Set<LucideIcon>([RefreshCw, RotateCw, Loader2]);
const LAYER = "absolute inset-0 transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none";

export const ICON_LOOK = {
  ghost: "text-muted-foreground hover:bg-primary/15 hover:text-primary aria-pressed:bg-primary/15 aria-pressed:text-primary aria-expanded:text-primary",
  outline: "border border-foreground/10 bg-foreground/5 text-muted-foreground hover:border-primary/40 hover:bg-primary/15 hover:text-primary aria-pressed:border-primary/40 aria-pressed:bg-primary/15 aria-pressed:text-primary aria-expanded:text-primary",
  default: "",
};

const STILL = {
  ghost: "hover:bg-transparent hover:text-muted-foreground",
  outline: "hover:border-foreground/10 hover:bg-foreground/5 hover:text-muted-foreground",
  default: "hover:bg-primary",
};

export type IconButtonProps = Omit<ButtonProps, "children" | "size" | "variant" | "asChild"> &
  Pick<ComponentProps<typeof GlassTip>, "tone" | "colors" | "side"> & {
    icon: LucideIcon;
    label: string;
    hint?: string;
    variant?: keyof typeof ICON_LOOK;
    danger?: boolean;
    small?: boolean;
    action?: () => unknown;
    early?: boolean;
    busy?: boolean;
    spinning?: boolean;
    done?: LucideIcon;
    doneLabel?: string;
    badge?: ReactNode;
  };

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, hint, tone, colors, side, variant = "outline", danger, small, action, early, busy, spinning, done: Done = Check, doneLabel, badge, className, onClick, ...props },
  ref,
) {
  const [phase, setPhase] = useState<"idle" | "pending" | "done">("idle");
  const timer = useRef(0);
  const wait = useRef(0);
  const running = useRef(false);
  const wasBusy = useRef(false);
  const live = useRef(true);
  const face = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      window.clearTimeout(timer.current);
      window.clearTimeout(wait.current);
    };
  }, []);

  const finish = () => {
    setPhase("done");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPhase("idle"), DONE_MS);
  };

  useEffect(() => {
    if (!busy && wasBusy.current) finish();
    wasBusy.current = !!busy;
  }, [busy]);

  const pending = !!busy || !!spinning || phase === "pending";
  const finished = !pending && phase === "done";
  const name = finished && doneLabel ? doneLabel : label;
  const Working = TURNS.has(Icon) ? Icon : Loader2;

  const run = async () => {
    if (!action) return;
    running.current = true;
    window.clearTimeout(timer.current);
    setPhase(early ? "done" : "idle");
    if (!early) wait.current = window.setTimeout(() => setPhase("pending"), WAIT_MS);
    let ok = false;
    try {
      ok = (await action()) !== false;
    } catch {
      ok = false;
    }
    running.current = false;
    window.clearTimeout(wait.current);
    if (!live.current || wasBusy.current) return;
    if (ok) finish();
    else setPhase("idle");
  };

  const press = (e: MouseEvent<HTMLButtonElement>) => {
    if (pending || running.current) {
      e.preventDefault();
      return;
    }
    face.current?.classList.remove("icon-press");
    void face.current?.offsetWidth;
    face.current?.classList.add("icon-press");
    onClick?.(e);
    void run();
  };

  return (
    <GlassTip label={name} hint={hint} tone={tone} colors={colors} side={side}>
      <Button
        ref={ref}
        type="button"
        size="icon"
        variant={variant}
        {...props}
        aria-label={props["aria-label"] ?? name}
        aria-busy={pending || undefined}
        aria-disabled={pending || props["aria-disabled"]}
        onClick={press}
        className={cn("relative h-8 w-8 shrink-0", small && "h-6 w-6", ICON_LOOK[variant], danger && "hover:border-destructive/40 hover:bg-destructive/15 hover:text-destructive", "aria-disabled:opacity-50 aria-busy:opacity-100", pending && "cursor-progress", className, props.disabled && cn("cursor-not-allowed disabled:pointer-events-auto motion-safe:active:scale-100", STILL[variant]))}
      >
        <span ref={face} className="relative h-4 w-4" aria-hidden="true">
          <span className={cn(LAYER, (finished || (pending && Working !== Icon)) && "rotate-45 scale-50 opacity-0")}>
            <Icon className={pending && Working === Icon ? "motion-safe:animate-spin" : undefined} />
          </span>
          {pending && Working !== Icon && <Loader2 className="absolute inset-0 motion-safe:animate-spin" />}
          <span className={cn(LAYER, "text-emerald-400", !finished && "-rotate-45 scale-50 opacity-0")}>{(action || busy !== undefined || finished) && <Done />}</span>
        </span>
        {badge}
      </Button>
    </GlassTip>
  );
});

type IconLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & Pick<IconButtonProps, "icon" | "label" | "hint" | "tone" | "side" | "small">;

export function IconLink({ icon: Icon, label, hint, tone, side, small, className, ...props }: IconLinkProps) {
  return (
    <GlassTip label={label} hint={hint} tone={tone} side={side}>
      <Button asChild size="icon" variant="ghost" className={cn("h-8 w-8 shrink-0 motion-safe:active:[&_svg]:scale-75 [&_svg]:transition-transform", small && "h-6 w-6", ICON_LOOK.ghost, className)}>
        <a aria-label={label} target="_blank" rel="noreferrer" {...props}>
          <Icon aria-hidden="true" />
        </a>
      </Button>
    </GlassTip>
  );
}
