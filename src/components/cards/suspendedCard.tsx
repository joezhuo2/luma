import { Suspense, type ComponentType } from "react";
import type { CardProps } from "./card";
import { CardFrame } from "./CardFrame";
import { lazyCard } from "./lazyCard";

export function suspendedCard(load: () => Promise<{ default: ComponentType<CardProps> }>): ComponentType<CardProps> {
  const Card = lazyCard(load);
  return function SuspendedCard(props: CardProps) {
    return (
      <Suspense fallback={<CardFrame loading />}>
        <Card {...props} />
      </Suspense>
    );
  };
}
