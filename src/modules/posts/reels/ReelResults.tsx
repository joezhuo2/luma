import { useMemo } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Table } from "../Insights";
import { median } from "../lessons";
import { reelNumbers } from "./lessons";
import { reelTitle, watched, type Reel } from "./model";

const DIGITS = new Intl.NumberFormat("en-US");
const shown = (n: number | null) => (n === null ? "" : DIGITS.format(n));
const HEADS = ["Views", "Likes", "Comments", "Shares", "Saves", "Watched", "Stars, week"];

export function ReelResults({ reels, tables = true }: { reels: Reel[]; tables?: boolean }) {
  const n = useMemo(() => reelNumbers(reels), [reels]);
  if (!n.rated.length) return <p className="text-sm text-muted-foreground">No results yet. Sync reads them from your Instagram page.</p>;
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Median <AnimatedNumber className="font-medium text-foreground" value={Math.round(median(n.rated.map((r) => r.views)))} /> views over {n.rated.length} {n.rated.length === 1 ? "reel" : "reels"}
      </p>
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1.5 pr-3 font-medium">Reel</th>
              {HEADS.map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap py-1.5 pl-3 text-right font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {n.rated.map((r) => (
              <tr key={r.path} className="border-t border-border/40 tabular-nums">
                <td className="w-full max-w-0 truncate py-1.5 pr-3" title={reelTitle(r, 200)}>
                  {r.project && <span className="text-muted-foreground">{r.project} </span>}
                  {reelTitle(r)}
                </td>
                {[r.views, r.likes, r.comments, r.shares, r.saves].map((v, i) => (
                  <td key={HEADS[i]} className={`py-1.5 pl-3 text-right ${i ? "text-muted-foreground" : "font-medium"}`}>{shown(v)}</td>
                ))}
                <td className="py-1.5 pl-3 text-right text-muted-foreground">{watched(r) === null ? "" : `${watched(r)}%`}</td>
                <td className="py-1.5 pl-3 text-right text-muted-foreground">{shown(r.stars_week)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tables && (
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          {n.projects.length > 0 && <Table title="Project" rows={n.projects} unit="Reels" />}
          {n.lengths.length > 0 && <Table title="Length" rows={n.lengths} unit="Reels" />}
          {n.styles.length > 0 && <Table title="Style" rows={n.styles} unit="Reels" />}
        </div>
      )}
    </div>
  );
}
