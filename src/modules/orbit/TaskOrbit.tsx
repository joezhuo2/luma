export function TaskOrbit({ done, added }: { done: number; added: number }) {
  const max = Math.max(1, done, added);
  const ring = (r: number, value: number, cls: string) => {
    const c = 2 * Math.PI * r;
    return (
      <>
        <circle cx="48" cy="48" r={r} className="orbit-ring-track" />
        {value > 0 && <circle cx="48" cy="48" r={r} className={cls} strokeDasharray={`${(value / max) * c} ${c}`} transform="rotate(-90 48 48)" />}
      </>
    );
  };
  return (
    <svg viewBox="0 0 96 96" className="orbit-chart graph-glide w-24 h-24 shrink-0" role="img" aria-label={`${done} completed, ${added} added`}>
      {ring(40, done, "orbit-ring-done")}
      {ring(28, added, "orbit-ring-added")}
      <circle cx="48" cy="48" r="15" className="orbit-ring-core" />
    </svg>
  );
}
