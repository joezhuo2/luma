import type { LucideIcon } from "lucide-react";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { cn } from "@/lib/utils";

type IconOption<T extends string> = { value: T; label: string; icon: LucideIcon; text?: string };

export function IconChoice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: IconOption<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <GlideEffect role="group" aria-label={label} className="flex w-fit gap-0.5 rounded-full bg-white/5 p-0.5">
      {options.map(({ value: v, label: name, icon: Icon, text }) => (
        <GlassTip key={v} label={name}>
          <button
            type="button"
            aria-label={name}
            aria-pressed={value === v}
            data-active={value === v}
            onClick={() => onChange(v)}
            className={cn(
              "flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-2 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              value === v ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {text && <span aria-hidden>{text}</span>}
          </button>
        </GlassTip>
      ))}
    </GlideEffect>
  );
}
