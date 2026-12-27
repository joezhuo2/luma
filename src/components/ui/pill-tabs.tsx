import { useEffect, useRef } from "react";
import { m } from "framer-motion";

export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  pillId,
  radio,
  even,
  className = "flex-wrap",
}: {
  items: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  pillId: string;
  radio?: boolean;
  even?: boolean;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const [box, tab] = [row.current, row.current?.querySelector<HTMLElement>('[aria-selected="true"]')];
    if (even && box && tab) box.scrollTo?.({ left: tab.offsetLeft - (box.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
  }, [even, value]);
  return (
    <m.div ref={row} layoutScroll={even} role={radio ? "radiogroup" : "tablist"} aria-label={label} className={`max-w-full glass-card p-1 gap-1 self-start ${even ? "relative flex overflow-x-auto scrollbar-thin" : `inline-flex ${className}`}`}>
      {items.map((s) => {
        const active = s.id === value;
        return (
          <button
            key={s.id}
            type="button"
            role={radio ? "radio" : "tab"}
            aria-selected={radio ? undefined : active}
            aria-checked={radio ? active : undefined}
            onClick={() => onChange(s.id)}
            className={`relative rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${even ? "min-w-28 flex-1 basis-0 focus-visible:ring-inset" : ""} ${active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {active && <m.span layoutId={pillId} className="absolute inset-0 rounded-lg bg-primary" transition={{ type: "spring", bounce: 0, duration: 0.3 }} />}
            <span className="relative z-10">
              {s.label}
              {!!s.count && <span className="ml-1.5 text-xs opacity-70">{s.count}</span>}
            </span>
          </button>
        );
      })}
    </m.div>
  );
}
