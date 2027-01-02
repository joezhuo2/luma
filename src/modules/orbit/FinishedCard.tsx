import { PackageCheck } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { GlassTip } from "@/components/ui/glass-tooltip";
import type { FinishedGroup, FinishedItem } from "@/lib/orbit/finished";
import { bodyPx } from "@/components/cards/cardRows";
import { CardSections } from "@/components/cards/CardFrame";
import { unitOf } from "@/lib/orbit/orbitReview";
import { isDesktop, openExternal } from "@/lib/native/platform";
import { itemsOf, MoreRows, rowsIn } from "@/modules/orbit/bits";
import { useFinished } from "@/modules/orbit/useFinished";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";
import { errorText } from "@/lib/values";

function openLink(e: React.MouseEvent, url: string) {
  if (!isDesktop()) return;
  e.preventDefault();
  openExternal(url).catch((err) => toast.error("Could not open the link", { description: errorText(err) }));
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

function Group({ group, cap }: { group: FinishedGroup; cap: number }) {
  return (
    <div className="min-w-0">
      <h3 className="orbit-subhead orbit-subhead-ice">
        {group.label} <span className="tabular-nums text-muted-foreground">{group.items.length}</span>
      </h3>
      <MoreRows items={group.items} cap={cap} row={(item, i) => <Row key={`${item.title}-${i}`} item={item} />} />
    </div>
  );
}

function Finished({ w, h, settings, review }: ReviewCardProps) {
  const { groups, loading, githubError, retryGithub } = useFinished(review.period, review);
  const items = groups.flatMap((g) => g.items);
  const small = w * h === 1;
  const total = items.length > 0 && `${items.length} this ${unitOf(review.period.kind)}`;
  const room = bodyPx(h) / Math.max(1, Math.ceil(groups.length / w)) - 40;
  return (
    <OrbitFrame icon={PackageCheck} loading={loading} actions={!loading && !small && total && <span className="text-xs text-muted-foreground tabular-nums">{total}</span>}>
      {!groups.length ? (
        <p className="orbit-empty">Nothing finished yet.</p>
      ) : small ? (
        <CardSections
          w={w}
          h={h}
          max={itemsOf(settings)}
          top={<p className="truncate text-sm text-muted-foreground">{total}</p>}
          topPx={20}
          label="Finished"
          items={items.map((item, i) => ({ item, i }))}
          row={({ item, i }) => (
            <div key={i} className="orbit-names h-6 content-center" role="presentation">
              <Row item={item} />
            </div>
          )}
        />
      ) : (
        <div className={`grid gap-4 ${w === 3 ? "grid-cols-3" : w === 2 ? "grid-cols-2" : ""}`}>
          {groups.map((g) => (
            <Group key={g.id} group={g} cap={rowsIn(g.items.length, room, itemsOf(settings))} />
          ))}
        </div>
      )}
      {githubError && (
        <GlassTip label={githubError.message || String(githubError)} tone="orbit">
          <p className="text-[11px] text-muted-foreground mt-3">
            GitHub could not be read, so releases, pull requests and issues are missing.{" "}
            <button type="button" className="orbit-more" onClick={retryGithub}>
              Try again
            </button>
          </p>
        </GlassTip>
      )}
    </OrbitFrame>
  );
}

export const FinishedCard = reviewCard(Finished, { icon: PackageCheck, keyed: true, history: true });
export default FinishedCard;
