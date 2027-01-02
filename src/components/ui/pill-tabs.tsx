import { GlideEffect } from "@/components/crystal/GlideEffect";
import { chooseWithArrows } from "@/lib/app/arrowKeys";

export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  radio,
  even,
  className = "flex-wrap",
}: {
  items: { id: T; label: string; count?: number; note?: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  radio?: boolean;
  even?: boolean;
  className?: string;
}) {
  const tabStop = items.some((s) => s.id === value) ? value : items[0]?.id;
  return (
    <GlideEffect
      role={radio ? "radiogroup" : "tablist"}
      aria-label={label}
      onKeyDown={chooseWithArrows}
      className={`max-w-full glass-card p-1 gap-1 [--cd-spring:cubic-bezier(0.2,0.8,0.2,1)] [--cd-glide-bg:hsl(var(--primary))] [--cd-glide-shadow:none] [--cd-glide-radius:0.5rem] ${even ? "flex w-full" : "inline-flex self-start"} ${className}`}
    >
      {items.map((s) => {
        const active = s.id === value;
        return (
          <button
            key={s.id}
            type="button"
            role={radio ? "radio" : "tab"}
            aria-selected={radio ? undefined : active}
            aria-checked={radio ? active : undefined}
            tabIndex={s.id === tabStop ? 0 : -1}
            data-active={active || undefined}
            onClick={() => onChange(s.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${even ? "flex-1 basis-0" : ""} ${active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {s.label}
            {!!s.count && <span className="ml-1.5 text-xs opacity-70">{s.count}</span>}
            {s.note && <span role="img" aria-label={s.note} title={s.note} className="ml-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-current align-middle" />}
          </button>
        );
      })}
    </GlideEffect>
  );
}
