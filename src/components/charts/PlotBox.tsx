import type { KeyboardEvent, ReactNode } from "react";

export function PlotBox({
  label,
  width,
  height,
  count,
  at,
  read,
  across = 1,
  down = 1,
  show,
  hide,
  children,
}: {
  label: string;
  width: number;
  height: number;
  count: number;
  at: number | undefined;
  read: (i: number) => string;
  across?: number;
  down?: number;
  show: (i: number) => void;
  hide: () => void;
  children: ReactNode;
}) {
  const now = Math.min(count - 1, at ?? count - 1);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const to = { ArrowRight: now + across, ArrowLeft: now - across, ArrowDown: now + down, ArrowUp: now - down, Home: 0, End: count - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(to >= 0 && to < count ? to : now);
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={now + 1}
      aria-valuetext={read(now)}
      onKeyDown={onKeyDown}
      onBlur={hide}
      className="relative rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      style={{ width, height }}
    >
      {children}
    </div>
  );
}
