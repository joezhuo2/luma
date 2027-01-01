import { useEffect } from "react";
import { deliver } from "@/lib/app/notifications";
import { useNotifySettings } from "@/lib/settings/notifySettings";
import { usePerfSettings } from "@/lib/settings/perfSettings";
import { nextDue, wishlistAlerts } from "./model";
import { useWishlist, wishlist } from "./store";

export const TICK_MS = 3 * 60_000;

export default function WishlistAutomation() {
  const { items } = useWishlist();
  const { wishlistAlerts: alerts } = useNotifySettings();
  const { backgroundRefresh } = usePerfSettings();
  const tracking = items.some((i) => i.url && !i.boughtAt);

  useEffect(() => {
    if (!tracking) return;
    const tick = () => {
      if (alerts) deliver(wishlistAlerts(wishlist.getState().items, new Date()));
      if (!navigator.onLine || (document.hidden && !backgroundRefresh)) return;
      const due = nextDue(wishlist.getState().items, Date.now());
      if (due) void wishlist.check(due.id);
    };
    tick();
    const id = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(id);
  }, [tracking, alerts, backgroundRefresh]);

  useEffect(() => {
    if (alerts) deliver(wishlistAlerts(items, new Date()));
  }, [items, alerts]);

  return null;
}
