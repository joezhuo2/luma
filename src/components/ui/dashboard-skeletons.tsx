import { Skeleton } from "@/components/ui/skeleton";
import { nowBarExpected } from "@/lib/app/nowBar";
import { cn } from "@/lib/utils";

/** Marks a content-only skeleton as a busy region for screen readers. */
function SkeletonRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={className}>
      {children}
      <span className="sr-only">{label}</span>
    </div>
  );
}

/** A stack of text lines with varied widths, so it reads as prose rather than a block. */
export function SkeletonLines({
  count = 3,
  className,
  widths = ["w-full", "w-11/12", "w-4/5", "w-2/3"],
}: {
  count?: number;
  className?: string;
  widths?: string[];
}) {
  return (
    <div className={cn("space-y-2", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className={cn("h-4 rounded", widths[i % widths.length])} />
      ))}
    </div>
  );
}

/** Section label above a widget's content. */
function SkeletonLabel() {
  return <Skeleton className="h-3 w-32 rounded" />;
}

export function LedgerSkeleton() {
  return (
    <SkeletonRegion label="Loading your trades" className="space-y-4">
      <div className="glass-card p-6">
        <SkeletonLines count={2} />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="glass-card p-3">
            <SkeletonLines count={2} widths={["w-1/2", "w-3/4"]} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="glass-card h-60 p-5 space-y-4">
            <SkeletonLabel />
            <SkeletonLines count={6} />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function NowSkeleton() {
  if (!nowBarExpected()) return null;
  return (
    <div aria-hidden="true" className="glass-card mb-4 flex h-[46px] items-center px-4">
      <Skeleton className="h-3 w-64 rounded" />
    </div>
  );
}
