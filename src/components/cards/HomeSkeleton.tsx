import { NowSkeleton, SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { COLS, GAP_PX, narrow, rowPx, useCardLayout, type Placed } from "@/lib/cards/cardLayout";
import { cardScale, lookFor, useLook } from "@/lib/settings/look";
import { useColumns } from "./useColumns";

const FIRST: Placed = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`${i}`, { x: i % COLS, y: Math.floor(i / COLS), w: 1, h: 1 }]));

export function HomeSkeleton() {
  const saved = useCardLayout("home").cards;
  const cols = useColumns();
  const row = rowPx(cardScale(lookFor("home", useLook())));
  const placed = narrow(Object.keys(saved).length ? saved : FIRST, cols);
  return (
    <div role="status" aria-busy="true" aria-label="Loading Home" className="rest-page space-y-4">
      <div className="flex h-9 items-center">
        <Skeleton className="h-5 w-24 rounded" />
      </div>
      <NowSkeleton />
      <div className="grid" style={{ gap: GAP_PX, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: row }}>
        {Object.entries(placed).map(([id, { x, y, w, h }]) => (
          <div key={id} className="glass-card p-6" style={{ gridColumn: `${x + 1} / span ${w}`, gridRow: `${y + 1} / span ${h}` }}>
            <Skeleton className="h-3 w-32 rounded" />
            <SkeletonLines className="mt-5" count={3} widths={["w-3/5", "w-4/5", "w-1/2"]} />
          </div>
        ))}
      </div>
    </div>
  );
}
