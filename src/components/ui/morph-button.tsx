import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassTip } from "@/components/ui/glass-tooltip";

const SHOWN_MS = 1500;
const ICON = "absolute inset-0 transition-[transform,opacity] duration-200 ease-out";

interface Props {
  icon: LucideIcon;
  done: LucideIcon;
  label: string;
  doneLabel: string;
  hint?: string;
  disabled?: boolean;
  onPress: () => Promise<boolean>;
}

export function MorphButton({ icon: Icon, done: Done, label, doneLabel, hint, disabled, onPress }: Props) {
  const [pressed, setPressed] = useState(false);
  const busy = useRef(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const press = async () => {
    if (busy.current) return;
    busy.current = true;
    window.clearTimeout(timer.current);
    setPressed(true);
    const ok = await onPress().catch(() => false);
    busy.current = false;
    if (ok) timer.current = window.setTimeout(() => setPressed(false), SHOWN_MS);
    else setPressed(false);
  };
  return (
    <GlassTip label={pressed ? doneLabel : label} hint={hint}>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={pressed ? doneLabel : label}
        disabled={disabled}
        onClick={() => void press()}
        className={`group h-8 w-8 hover:bg-primary/15 hover:text-primary active:bg-primary/25 ${pressed ? "text-primary" : ""}`}
      >
        <span className="relative h-4 w-4 transition-transform duration-200 ease-out motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:scale-110 motion-safe:group-active:translate-y-0 motion-safe:group-active:scale-75" aria-hidden="true">
          <Icon className={`${ICON} ${pressed ? "rotate-45 scale-50 opacity-0" : ""}`} />
          <Done className={`${ICON} ${pressed ? "" : "-rotate-45 scale-50 opacity-0"}`} />
        </span>
      </Button>
    </GlassTip>
  );
}
