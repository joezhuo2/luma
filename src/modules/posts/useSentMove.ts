import { useEffect, useRef } from "react";
import { useStored } from "@/lib/data/stored";

export function useSentMove(key: string, ready: boolean, notes: { path: string; status: string; sent_at: string }[], mark: (path: string) => Promise<unknown>) {
  const [old, setOld] = useStored<string[] | null>(key, null);
  const moving = useRef(false);
  useEffect(() => {
    if (!ready || !old || moving.current) return;
    moving.current = true;
    const open = notes.filter((n) => old.includes(n.path) && n.status !== "posted" && !n.sent_at);
    void (async () => {
      const failed: string[] = [];
      for (const n of open) if (!(await mark(n.path))) failed.push(n.path);
      setOld(failed.length ? failed : null);
    })();
  }, [ready, old, notes, mark, setOld]);
}
