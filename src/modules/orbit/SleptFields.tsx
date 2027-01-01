import { useEffect, useState } from "react";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { sleptBetween, type Slept } from "@/lib/orbit/sleep";

/** The night before `day` as two times. An estimate says so until a time is changed. */
export function SleptFields({ day, value, onChange, disabled }: { day: string; value: Slept | null; onChange: (slept: Slept | null) => void; disabled?: boolean }) {
  const [from, setFrom] = useState(value?.from ?? "");
  const [to, setTo] = useState(value?.to ?? "");
  useEffect(() => {
    setFrom(value?.from ?? "");
    setTo(value?.to ?? "");
  }, [value?.from, value?.to, day]);

  const change = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom);
    setTo(nextTo);
    if (nextFrom && nextTo && nextFrom !== nextTo) onChange(sleptBetween(day, nextFrom, nextTo));
    else if (!nextFrom && !nextTo) onChange(null);
  };
  const field = "orbit-textarea py-1.5 text-xs w-32";
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" role="group" aria-label="Sleep">
      <span className="mr-1">Slept</span>
      <input type="time" value={from} onChange={(e) => change(e.target.value, to)} aria-label="Fell asleep" className={field} disabled={disabled} />
      to
      <input type="time" value={to} onChange={(e) => change(from, e.target.value)} aria-label="Woke up" className={field} disabled={disabled} />
      {value && <span className="tabular-nums">{value.hours} h</span>}
      {value?.estimate && (
        <GlassTip label="An estimate from PC use" hint="Change a time to correct it" tone="orbit">
          <span className="orbit-agenda-tag" tabIndex={0}>
            estimate
          </span>
        </GlassTip>
      )}
    </div>
  );
}
