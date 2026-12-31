import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { useCard } from "./card";

export function lazyCard<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  const tries: LazyExoticComponent<ComponentType<P>>[] = [];
  return function LazyCard(props: P) {
    const { attempt = 0 } = useCard();
    const Card = (tries[attempt] ??= lazy(load)) as ComponentType<P>;
    return <Card {...props} />;
  };
}
