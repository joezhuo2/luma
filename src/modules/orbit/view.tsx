import { createContext, useContext, type ComponentProps, type ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import { CardFrame } from "@/components/cards/CardFrame";
import { useCard, type CardProps } from "@/components/cards/card";
import { useOrbitReview, type OrbitReviewResult } from "@/hooks/useOrbitReview";
import { useSeenNow } from "@/hooks/useSeenNow";
import { inProgressPeriod, latestReadyPeriod, type Review, type ReviewKind, type ReviewPeriod } from "@/lib/orbit/orbitReview";
import { orbitStore } from "@/lib/orbit/orbitStore";
import { cn } from "@/lib/utils";

export interface OrbitView {
  result: OrbitReviewResult;
  period: ReviewPeriod;
  inProgress: boolean;
}

export interface OrbitPageView extends OrbitView {
  habitGrid: "weekly" | "monthly";
  focusToday: boolean;
  toMoods: boolean;
  onYear: () => void;
}

export const OrbitPageContext = createContext<OrbitPageView | null>(null);
export const useOrbitPage = () => useContext(OrbitPageContext);

const LandContext = createContext<(() => void) | undefined>(undefined);

export function OrbitFrame({ fixed, land, className, ...props }: Omit<ComponentProps<typeof CardFrame>, "surface" | "onOpen"> & { fixed?: boolean; land?: () => void }) {
  const page = useOrbitPage();
  const { onOpen } = useCard();
  const before = useContext(LandContext) ?? land;
  const open =
    onOpen &&
    (() => {
      before?.();
      onOpen();
    });
  return <CardFrame surface={page ? "orbit-card" : undefined} data-fixed={fixed || undefined} className={cn("orbit-tones", className)} onOpen={open} {...props} />;
}

export type ReviewCardProps = CardProps & { view: OrbitView; review: Review };

interface Options {
  icon: LucideIcon;
  finished?: boolean;
  keyed?: boolean;
  history?: boolean;
  kind?: ReviewKind;
}

export function reviewCard(Body: ComponentType<ReviewCardProps>, { icon, finished, keyed, history, kind: only }: Options): ComponentType<CardProps> {
  function Shown({ view, ...props }: CardProps & { view: OrbitView }) {
    const pinned = !useOrbitPage();
    const { review, loading, historyError } = view.result;
    if (loading || !review) return <OrbitFrame icon={icon} loading />;
    if (pinned && history && historyError)
      return (
        <OrbitFrame icon={icon}>
          <p className="orbit-empty">Completions and focus time could not be loaded. Open The Orbit to see why.</p>
        </OrbitFrame>
      );
    return <Body key={keyed ? `${review.period.kind}-${review.period.key}` : undefined} {...props} view={view} review={review} />;
  }

  function Pinned(props: CardProps) {
    const kind = only ?? (props.settings.period as ReviewKind);
    const now = useSeenNow();
    const running = finished ? null : inProgressPeriod(kind, now);
    const period = running ?? latestReadyPeriod(kind, now);
    const result = useOrbitReview(period);
    const land = () => {
      orbitStore.setView(kind);
      if (finished) orbitStore.land("finished");
    };
    return (
      <LandContext.Provider value={land}>
        <Shown {...props} view={{ result, period, inProgress: !!running }} />
      </LandContext.Provider>
    );
  }

  return function ReviewCard(props: CardProps) {
    const page = useOrbitPage();
    return page ? <Shown {...props} view={page} /> : <Pinned {...props} />;
  };
}
