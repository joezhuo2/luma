import { useQuery } from "@tanstack/react-query";
import { idbRequest, idbStore } from "@/lib/data/idb";
import type { SeenReel } from "./match";

const DB = "luna-reel-covers";
const KEY = ["vault", "reel-covers"];

export async function saveCovers(seen: SeenReel[]) {
  const fresh = seen.filter((s) => s.cover);
  if (!fresh.length) return;
  const store = await idbStore(DB, "readwrite");
  await Promise.all(fresh.map((s) => idbRequest(store.put(s.cover, s.code))));
}

export const useCover = (code: string) =>
  useQuery({ queryKey: [...KEY, code], queryFn: async () => (await idbRequest<string | undefined>((await idbStore(DB, "readonly")).get(code))) ?? null, enabled: !!code, retry: false, staleTime: Infinity }).data ?? null;
