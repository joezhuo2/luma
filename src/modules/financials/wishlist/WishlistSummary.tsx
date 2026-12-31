import { useMemo } from "react";
import { CARD_TITLE } from "../shared";
import { atTarget, itemMoney, lastPoint, price, priceStats, sumByCurrency } from "./model";
import { useDamagedList, useWishlist } from "./store";

export function WishlistSummary({ onOpen }: { onOpen?: () => void }) {
  const { items } = useWishlist();
  const damaged = useDamagedList();
  const { open, totals, best, ready } = useMemo(() => {
    const open = items.filter((i) => !i.boughtAt);
    const deals = open.map((item) => ({ item, off: priceStats(item)?.discount ?? 0 })).filter((d) => d.off > 0);
    return { open, totals: sumByCurrency(open.map(itemMoney)).totals, best: deals.sort((a, b) => b.off - a.off)[0], ready: open.filter(atTarget).length };
  }, [items]);
  const Shell = onOpen ? "button" : "div";
  const bestPoint = best && lastPoint(best.item);

  return (
    <Shell {...(onOpen ? { type: "button" as const, onClick: onOpen } : {})} className="glass-card-hover block w-full space-y-2 p-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
      <span className={`block ${CARD_TITLE}`}>Wishlist</span>
      {open.length === 0 ? (
        <span className="block text-xs text-muted-foreground">{damaged ? "Your saved wishlist could not be read. Open it to copy the old data." : "Nothing on your wishlist yet."}</span>
      ) : (
        <>
          <span className="block text-lg font-semibold tabular-nums">{totals.map((t) => price(t.total, t.currency)).join(" + ") || "No prices yet"}</span>
          <span className="block text-xs text-muted-foreground">
            {open.length} {open.length === 1 ? "item" : "items"}
            {ready > 0 && ` · ${ready} at your target`}
          </span>
          {bestPoint && (
            <span className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate">{best.item.name}</span>
              <span className="shrink-0 tabular-nums text-accent">
                {price(bestPoint.price, bestPoint.currency)}, {best.off}% off
              </span>
            </span>
          )}
        </>
      )}
    </Shell>
  );
}
