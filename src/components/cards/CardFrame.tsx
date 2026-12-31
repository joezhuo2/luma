import type { HTMLAttributes, MouseEvent, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { CardLink } from "@/components/views/CardLink";
import { ROW_PX, GAP_PX } from "@/lib/cardLayout";
import { cn } from "@/lib/utils";
import { useCard } from "./card";

export const CONTROL =
  'a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [role="slider"], [contenteditable="true"], [data-no-drag]';

const HEAD_PX = 94;
const TOP_PX = 60;
const EXTRA_PX = 136;
const LINE_PX = 28;

type FrameProps = HTMLAttributes<HTMLDivElement> & {
  icon?: LucideIcon;
  actions?: ReactNode;
  onOpen?: () => void;
  surface?: string;
  loading?: boolean;
};

export function CardFrame({ icon: Icon, actions, onOpen, surface = "glass-card-hover", loading, className, children, ...props }: FrameProps) {
  const card = useCard();
  const open = onOpen ?? card.onOpen;
  const openFromBody = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (open && e.currentTarget.contains(target) && !target.closest(CONTROL)) open();
  };
  return (
    <div className={cn("group relative flex h-full min-h-0 flex-col gap-3 p-6", surface, className)} {...props}>
      {open && <CardLink label={`Open ${card.label}`} onClick={open} />}
      <div className="flex h-8 shrink-0 items-center gap-2">
        {Icon && <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-widest text-primary">{card.title}</h2>
        {actions && <div className="relative z-10 flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      <div onClick={openFromBody} className={cn("relative min-h-0 flex-1 overflow-y-auto overscroll-auto scrollbar-thin", open && "cursor-pointer")}>
        {loading ? <SkeletonLines count={3} /> : children}
      </div>
    </div>
  );
}

const linesIn = (w: number, h: number, extra: boolean) =>
  Math.max(1, Math.floor((h * ROW_PX + (h - 1) * GAP_PX - HEAD_PX - TOP_PX - (extra && w === 1 ? EXTRA_PX : 0)) / LINE_PX));

export function CardSections({ w, h, max = Infinity, top, list, extra }: { w: number; h: number; max?: number; top: ReactNode; list?: (lines: number) => ReactNode; extra?: ReactNode }) {
  const area = w * h;
  const aside = area > 2 && !!extra;
  const main = (
    <div className="min-w-0 space-y-3">
      <div>{top}</div>
      {area > 1 && list?.(Math.min(max, linesIn(w, h, aside)))}
    </div>
  );
  if (!aside) return main;
  return (
    <div className={w > 1 ? "grid grid-cols-2 gap-6" : "space-y-4"}>
      {main}
      <div className="min-w-0 space-y-4">{extra}</div>
    </div>
  );
}

export function CardLine({ icon, children, end, onClick, className }: { icon?: ReactNode; children: ReactNode; end?: ReactNode; onClick?: () => void; className?: string }) {
  const Tag = onClick ? "button" : "div";
  return (
    <li>
      <Tag
        type={onClick ? "button" : undefined}
        onClick={onClick}
        className={cn(
          "flex h-7 w-full items-center gap-2 rounded-md text-left text-sm",
          onClick && "transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:opacity-80",
          className,
        )}
      >
        {icon}
        <span data-private className="min-w-0 flex-1 truncate">
          {children}
        </span>
        {end && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{end}</span>}
      </Tag>
    </li>
  );
}
