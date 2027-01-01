import type { SignalFolders } from "./folders";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToday } from "@/hooks/useToday";
import type { Site } from "./reels/model";
import { loadStudied, shownStudied, studiedPath, type Studied } from "./studied";

const NONE: Studied[] = [];

export function useStudied(folders: SignalFolders, site: Site, enabled: boolean) {
  const today = useToday();
  const query = useQuery({ queryKey: ["vault", "studied", studiedPath(folders, site)], queryFn: () => loadStudied(folders, site), enabled });
  const list = useMemo(() => shownStudied(query.data ?? NONE, site, today), [query.data, site, today]);
  return { list, today, loading: enabled && query.isLoading, error: query.data ? null : query.error };
}
