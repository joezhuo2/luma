import type { HTMLAttributes, MouseEvent, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { CardLink } from "@/components/views/CardLink";
import { cn } from "@/lib/utils";
import { useCard } from "./card";
import { BARS_PX, NUMBER_PX, fitRows, isBeside, listRoom } from "./cardRows";

export const CONTROL =
  'a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [role="slider"], [contenteditable="true"], [data-no-drag]';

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
    <div className={cn("group relative flex h-full min-h-0 flex-col gap-2 p-6", surface, className)} {...props}>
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

type SectionsProps<T> = {
  w: number;
  h: number;
  max?: number;
  top: ReactNode;
  topPx?: number;
  label?: string;
  items: readonly T[];
  total?: number;
  row: (item: T) => ReactNode;
  rowPx?: number;
  more?: boolean;
  empty?: ReactNode;
  extra?: ReactNode;
  extraPx?: number;
};

export function CardSections<T>({ w, h, max, top, topPx = NUMBER_PX, label, items, total = items.length, row, rowPx, more, empty, extra, extraPx = BARS_PX }: SectionsProps<T>) {
  const fit = fitRows(total, listRoom(w, h, topPx, extra ? extraPx : 0), { max, rowPx, more });
  const shown = Math.min(fit.shown, items.length);
  const left = fit.more || fit.shown > shown ? total - shown : 0;
  const beside = isBeside(w, h) && shown > 0;
  const place = beside ? "min-w-0" : "mt-2";
  const count = left > 0 && `+${left.toLocaleString("en-US")} more`;
  const list =
    items.length === 0 ? (
      empty && <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
    ) : fit.inline ? (
      <div className={cn("flex items-center gap-2", place)}>
        <ul aria-label={label} className="min-w-0 flex-1">
          {items.slice(0, 1).map(row)}
        </ul>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count}</span>
      </div>
    ) : shown > 0 ? (
      <ul aria-label={label} className={place}>
        {items.slice(0, shown).map(row)}
        {count && <li className="flex h-6 items-center text-xs tabular-nums text-muted-foreground">{count}</li>}
      </ul>
    ) : null;
  const columns = w > 1 ? 1 + Number(beside) + Number(!!extra) : 1;
  return (
    <div className={columns === 3 ? "grid grid-cols-3 gap-6" : columns === 2 ? "grid grid-cols-2 gap-6" : undefined}>
      <div className="min-w-0">
        {top}
        {!beside && list}
      </div>
      {beside && list}
      {extra && <div className={cn("min-w-0 space-y-4", w === 1 && "mt-4")}>{extra}</div>}
    </div>
  );
}

export function CardLine({ icon, children, sub, end, onClick, pressed, className }: { icon?: ReactNode; children: ReactNode; sub?: ReactNode; end?: ReactNode; onClick?: () => void; pressed?: boolean; className?: string }) {
  const Tag = onClick ? "button" : "div";
  return (
    <li>
      <Tag
        type={onClick ? "button" : undefined}
        onClick={onClick}
        aria-pressed={pressed}
        className={cn(
          "flex w-full items-center gap-2 rounded-md text-left text-sm",
          sub ? "h-10" : "h-6",
          onClick && "transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:opacity-80",
          className,
        )}
      >
        {icon}
        <span data-private className="min-w-0 flex-1">
          <span className="block truncate">{children}</span>
          {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
        </span>
        {end && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{end}</span>}
      </Tag>
    </li>
  );
}
