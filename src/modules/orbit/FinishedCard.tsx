import { useState } from "react";
import { PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { GlassTip } from "@/components/ui/glass-tooltip";
import type { FinishedGroup, FinishedItem } from "@/lib/finished";
import type { Review } from "@/lib/orbitReview";
import { unitOf } from "@/lib/orbitReview";
import { isDesktop, openExternal } from "@/lib/platform";
import { useFinished } from "@/modules/orbit/useFinished";

const SHOWN = 4;

function openLink(e: React.MouseEvent, url: string) {
  if (!isDesktop()) return;
  e.preventDefault();
  openExternal(url).catch((err) => toast.error("Could not open the link", { description: err instanceof Error ? err.message : String(err) }));
}

function Row({ item }: { item: FinishedItem }) {
  return (
    <GlassTip label={item.title} hint={item.url ? "Open in the browser" : undefined} tone="orbit">
      <li className="truncate">
        {item.url && /^https?:/i.test(item.url) ? (
          <a href={item.url} target="_blank" rel="noreferrer" onClick={(e) => openLink(e, item.url!)} className="hover:underline underline-offset-2">
            {item.title}
          </a>
        ) : (
          item.title
        )}
      </li>
    </GlassTip>
  );
}

function Group({ group }: { group: FinishedGroup }) {
  const [open, setOpen] = useState(false);
  const hidden = group.items.length - SHOWN;
  return (
    <div className="min-w-0">
      <h3 className="orbit-subhead orbit-subhead-ice">
        {group.label} <span className="tabular-nums text-muted-foreground">{group.items.length}</span>
      </h3>
      <ul className="orbit-names">
        {(open ? group.items : group.items.slice(0, SHOWN)).map((item, i) => (
          <Row key={`${item.title}-${i}`} item={item} />
        ))}
        {hidden > 0 && (
          <li>
            <button type="button" className="orbit-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              {open ? "Show less" : `+${hidden} more`}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

export function FinishedCard({ review }: { review: Review }) {
  const { groups, loading, githubError, retryGithub } = useFinished(review.period, review);
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);
  return (
    <section className="orbit-card md:col-span-2" aria-labelledby="orbit-finished">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="orbit-card-title">
          <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
          <span id="orbit-finished">Finished</span>
        </h2>
        {!loading && total > 0 && <span className="text-xs text-muted-foreground tabular-nums">{total} this {unitOf(review.period.kind)}</span>}
      </div>
      {loading ? (
        <div className="grid sm:grid-cols-2 gap-4" role="status" aria-busy="true" aria-label="Loading what you finished">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} aria-hidden="true">
              <div className="orbit-skeleton-bar w-24 mb-3" />
              <div className="orbit-skeleton-bar w-full h-12" />
            </div>
          ))}
        </div>
      ) : groups.length ? (
        <div className="grid sm:grid-cols-2 gap-4">
          {groups.map((g) => (
            <Group key={g.id} group={g} />
          ))}
        </div>
      ) : (
        <p className="orbit-empty">Nothing finished yet.</p>
      )}
      {!loading && githubError && (
        <GlassTip label={githubError.message || String(githubError)} tone="orbit">
          <p className="text-[11px] text-muted-foreground mt-3">
            GitHub could not be read, so releases, pull requests and issues are missing.{" "}
            <button type="button" className="orbit-more" onClick={retryGithub}>
              Try again
            </button>
          </p>
        </GlassTip>
      )}
    </section>
  );
}
