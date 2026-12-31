const GLIDE = "180ms cubic-bezier(0.22, 1, 0.36, 1)";

export interface TipRow {
  name: string;
  value: string;
  color: string;
}

export function Tip({ x, y, width, title, rows, visible = true, glide = false }: { x: number; y: number; width: number; title: string; rows: TipRow[]; visible?: boolean; glide?: boolean }) {
  const left = x > width / 2;
  return (
    <div
      data-side={left ? "left" : "right"}
      className={`glass-tooltip glass-tooltip-indigo pointer-events-none absolute z-10 w-max ${glide ? "animate-in fade-in-0" : ""}`}
      style={{
        top: y,
        left: x,
        opacity: visible ? 1 : 0,
        transform: `translate(${left ? "calc(-100% - 12px)" : "12px"}, -50%)`,
        transition: glide ? `left ${GLIDE}, top ${GLIDE}, transform ${GLIDE}, opacity 160ms ease-out` : undefined,
      }}
    >
      <span className="glass-tooltip-label">{title}</span>
      {rows.map((r) => (
        <span key={r.name} className="whitespace-nowrap">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: r.color }} />
          {r.name}
          {r.value && (
            <>
              : <span data-private>{r.value}</span>
            </>
          )}
        </span>
      ))}
    </div>
  );
}
