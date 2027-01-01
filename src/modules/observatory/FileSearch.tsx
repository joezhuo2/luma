import { useEffect, useRef, useState } from "react";
import { FileText, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { appUi } from "@/lib/app/appUi";
import { isDesktop } from "@/lib/native/platform";
import { cn } from "@/lib/utils";
import { pageTexts } from "./aiAsk";
import { findInPages, nameMatches, searchTerms } from "./fileMatch";
import { IconButton } from "@/components/ui/icon-button";
import { useCourseResources, type Resource } from "./resources/ingest";

type Found = Resource & { code: string };
interface Hit { r: Found; page?: number; snippet?: string }

const MAX_HITS = 50;

export function FileSearch({ codes, label }: { codes: string[]; label: string }) {
  const resources = useCourseResources(codes);
  const [query, setQuery] = useState("");
  const [inPdfs, setInPdfs] = useState(false);
  const [textHits, setTextHits] = useState<Hit[]>([]);
  const [reading, setReading] = useState(false);
  const terms = searchTerms(query);
  const key = terms.join(" ");
  const list = useRef(resources);
  list.current = resources;
  const files = resources.map((r) => r.pdf).join("\n");

  useEffect(() => {
    setTextHits((h) => (h.length ? [] : h));
    if (!inPdfs || key.length < 2) return;
    const words = key.split(" ");
    let stop = false;
    const timer = window.setTimeout(async () => {
      setReading(true);
      for (const r of list.current) {
        if (nameMatches(r, words)) continue;
        const pages = await pageTexts(r).catch(() => null);
        if (stop) return;
        const hit = pages && findInPages(pages, words);
        if (hit) setTextHits((h) => (h.length < MAX_HITS ? [...h, { r, ...hit }] : h));
      }
      setReading(false);
    }, 300);
    return () => {
      stop = true;
      window.clearTimeout(timer);
      setReading(false);
    };
  }, [inPdfs, key, files]);

  const hits: Hit[] = [...resources.filter((r) => nameMatches(r, terms)).slice(0, MAX_HITS).map((r) => ({ r })), ...textHits];
  const open = (h: Hit) => appUi.setObservatoryTarget({ code: h.r.code, tab: "Resources", resource: h.r.pdf, page: h.page });

  return (
    <div className="space-y-2 p-1">
      <div className="flex items-center gap-1">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label={label} placeholder={inPdfs ? "Search file names and PDF text" : "Search files"} value={query} onChange={(e) => setQuery(e.target.value)} className="h-8 pl-8" />
        </div>
        {isDesktop() && (
          <IconButton            variant="ghost"
            icon={FileText}
            label="Search PDF text"
            hint={inPdfs ? "On: also matches text inside each PDF" : "Off: matches file names and titles only"}
            aria-pressed={inPdfs}
            className={cn("hover:bg-primary/10 hover:text-primary", inPdfs && "bg-primary/15 text-primary")}
            action={() => {
              setInPdfs((v) => !v);
              return false;
            }}
          />
        )}
      </div>
      {terms.length > 0 && (
        <div className="glass-card p-1.5" role="region" aria-label="File search results">
          {hits.length > 0 ? (
            <ul className="max-h-80 overflow-y-auto overscroll-auto">
              {hits.map((h) => (
                <li key={`${h.r.pdf}#${h.page ?? 0}`}>
                  <button type="button" onClick={() => open(h)} className="w-full rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 truncate">{h.r.title || h.r.name}</span>
                      {(h.r.title || h.r.name) !== h.r.name && <span className="min-w-0 truncate text-xs text-muted-foreground">{h.r.name}</span>}
                      {codes.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{h.r.code}</span>}
                      {h.page && <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">p. {h.page}</span>}
                    </span>
                    {h.snippet && <span className="block truncate text-xs text-muted-foreground">{h.snippet}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            !reading && <p className="px-2 py-1 text-sm text-muted-foreground">No files match</p>
          )}
          {reading && <p role="status" className="px-2 py-1 text-xs text-muted-foreground motion-safe:animate-pulse">Searching PDF text…</p>}
        </div>
      )}
    </div>
  );
}
