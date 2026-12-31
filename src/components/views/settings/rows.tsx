import { createContext, useContext, type ReactNode } from "react";

export const SearchContext = createContext<{ query: string; report: (id: string, match: boolean) => void; active: string; flash: string | null; still: boolean }>({
  query: "",
  report: () => {},
  active: "",
  flash: null,
  still: true,
});

export function matchesQuery(query: string, ...texts: (string | null | undefined)[]): boolean {
  if (!query) return true;
  return texts.some((t) => t?.toLowerCase().includes(query));
}

export function Row({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const { query } = useContext(SearchContext);
  // Inside a matching section, rows that don't match fade back so the hit stands out.
  const dim = !matchesQuery(query, title, description);
  return (
    <div
      data-search-dim={dim || undefined}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0 transition-opacity ${dim ? "opacity-40" : ""}`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{description}</p>}
      </div>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
    </div>
  );
}
