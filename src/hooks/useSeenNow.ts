import { useEffect, useState } from "react";
import { useAppActivity } from "@/lib/app/appActivity";

export function useSeenNow(intervalMs = 60_000): Date {
  const { visible } = useAppActivity();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!visible) return;
    const refresh = () => setNow((cur) => (Date.now() - cur.getTime() < 1000 ? cur : new Date()));
    refresh();
    const id = window.setInterval(refresh, intervalMs);
    return () => window.clearInterval(id);
  }, [visible, intervalMs]);
  return now;
}
