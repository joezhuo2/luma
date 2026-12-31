import type { KeyboardEvent } from "react";
import { GlideEffect } from "@/components/crystal/GlideEffect";

export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  radio,
  even,
  className = "flex-wrap",
}: {
  items: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  radio?: boolean;
  even?: boolean;
  className?: string;
}) {
  const current = Math.max(0, items.findIndex((s) => s.id === value));
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const next = (to + items.length) % items.length;
    onChange(items[next].id);
    e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
  };
  return (
    <GlideEffect
      role={radio ? "radiogroup" : "tablist"}
      aria-label={label}
      className={`max-w-full glass-card p-1 gap-1 self-start [--cd-spring:cubic-bezier(0.2,0.8,0.2,1)] [--cd-glide-bg:hsl(var(--primary))] [--cd-glide-shadow:none] [--cd-glide-radius:0.5rem] ${even ? "flex" : "inline-flex"} ${className}`}
    >
      {items.map((s, i) => {
        const active = s.id === value;
        return (
          <button
            key={s.id}
            type="button"
            role={radio ? "radio" : "tab"}
            aria-selected={radio ? undefined : active}
            aria-checked={radio ? active : undefined}
            data-active={active || undefined}
            tabIndex={i === current ? 0 : -1}
            onKeyDown={(e) => onKeyDown(e, i)}
            onClick={() => onChange(s.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${even ? "flex-1 basis-0" : ""} ${active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {s.label}
            {!!s.count && <span className="ml-1.5 text-xs opacity-70">{s.count}</span>}
          </button>
        );
      })}
    </GlideEffect>
  );
}
