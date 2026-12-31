import { useMemo } from "react";
import { Heart } from "lucide-react";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { useOpenVault } from "../vaultView";
import { atTarget, itemMoney, lastPoint, price, priceStats, sumByCurrency } from "./model";
import { useDamagedList, useWishlist } from "./store";

export default function WishlistSummary({ w, h, settings }: CardProps) {
  const { items } = useWishlist();
  const damaged = useDamagedList();
  const onOpen = useOpenVault("wishlist");
  const { open, totals, rows } = useMemo(() => {
    const open = items.filter((i) => !i.boughtAt);
    const rows = open.map((item) => ({ item, last: lastPoint(item), off: priceStats(item)?.discount ?? 0, ready: atTarget(item) }));
    return { open, totals: sumByCurrency(open.map(itemMoney)).totals, rows: rows.sort((a, b) => Number(b.ready) - Number(a.ready) || b.off - a.off) };
  }, [items]);
  const ready = rows.filter((r) => r.ready).length;
  const shown = settings.deals ? rows.filter((r) => r.ready || r.off > 0) : rows;

  return (
    <CardFrame icon={Heart} onOpen={onOpen}>
      {open.length === 0 ? (
        <p className="text-sm text-muted-foreground">{damaged ? "Your saved wishlist could not be read. Open it to copy the old data." : "Nothing on your wishlist yet."}</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={Number(settings.items)}
          topPx={56}
          top={
            <>
              <p data-private className="truncate text-2xl font-bold leading-9 tabular-nums">
                {totals.map((t) => price(t.total, t.currency)).join(" + ") || "No prices yet"}
              </p>
              <p className="truncate text-xs leading-5 text-muted-foreground">
                {open.length} {open.length === 1 ? "item" : "items"}
                {ready > 0 && ` · ${ready} at your target`}
              </p>
            </>
          }
          label="Wishlist items"
          items={shown}
          empty="No discounts or targets reached."
          row={({ item, last, off, ready }) => (
            <CardLine
              key={item.id}
              end={
                last && (
                  <span data-private className={off > 0 || ready ? "text-accent" : undefined}>
                    {price(last.price, last.currency)}
                    {off > 0 && `, ${off}% off`}
                  </span>
                )
              }
            >
              {item.name}
            </CardLine>
          )}
        />
      )}
    </CardFrame>
  );
}
