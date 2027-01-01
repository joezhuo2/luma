import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ElementType, type ReactNode } from "react";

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

const SECTION_ENTER: Keyframe[] = [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }];

export function Section({ id, icon: Icon, title, children }: { id: string; icon: ElementType; title: string; children: ReactNode }) {
  const { query, report, active, flash, still } = useContext(SearchContext);
  const sectionRef = useRef<HTMLElement>(null);
  const [match, setMatch] = useState(true);
  const searching = query.length > 0;
  const hidden = searching ? !match : active.split("#")[0] !== id;

  useEffect(() => {
    const el = sectionRef.current;
    if (!hidden && !still && typeof el?.animate === "function") el.animate(SECTION_ENTER, { duration: 220, easing: "ease-out" });
  }, [hidden, active, still]);

  useLayoutEffect(() => {
    const next = matchesQuery(query, title, sectionRef.current?.textContent);
    setMatch(next);
    report(id, next);
  }, [query, title, id, report]);

  return (
    <section
      ref={sectionRef}
      hidden={hidden}
      data-settings-section={id}
      data-flash={flash === id || undefined}
      className="glass-card p-6 scroll-mt-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        <Icon className="w-4 h-4 text-primary" />
        {title}
      </h3>
      <div className="divide-y divide-white/[0.06] pt-4">{children}</div>
    </section>
  );
}
