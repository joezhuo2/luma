import { GlassTip } from "@/components/ui/glass-tooltip";

export interface CardBar {
  label: string;
  value: number;
  name?: string;
}

export function CardBars({ label, bars, format = String }: { label: string; bars: readonly CardBar[]; format?: (value: number) => string }) {
  const top = Math.max(1, ...bars.map((b) => b.value));
  return (
    <figure className="space-y-2">
      <figcaption className="truncate text-xs text-muted-foreground">{label}</figcaption>
      <ul className="flex h-24 gap-1" aria-label={label}>
        {bars.map((b, i) => (
          <GlassTip key={i} label={format(b.value)} hint={b.name ?? b.label}>
            <li className="flex min-w-0 flex-1 flex-col justify-end gap-1" aria-label={`${b.name ?? b.label}: ${format(b.value)}`}>
              <span className="min-h-0.5 rounded-sm bg-primary/60" style={{ height: `${(Math.max(0, b.value) / top) * 100}%` }} aria-hidden />
              <span className="h-4 shrink-0 truncate text-center text-[11px] leading-4 text-muted-foreground" aria-hidden>
                {b.label}
              </span>
            </li>
          </GlassTip>
        ))}
      </ul>
    </figure>
  );
}
