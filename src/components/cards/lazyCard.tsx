import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import { useCard } from "./card";
import { CardFrame } from "./CardFrame";

export function lazyCard<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  type Try = LazyExoticComponent<ComponentType<P>>;
  const tries = new Map<number, Try>();
  let loaded: Try | undefined;
  const start = (attempt: number) => {
    const next: Try = lazy(() =>
      load().then((module) => {
        loaded = next;
        return module;
      }),
    );
    tries.set(attempt, next);
    return next;
  };
  return function LazyCard(props: P) {
    const { attempt = 0 } = useCard();
    const Card = (loaded ?? tries.get(attempt) ?? start(attempt)) as ComponentType<P>;
    return (
      <Suspense fallback={<CardFrame loading />}>
        <Card {...props} />
      </Suspense>
    );
  };
}
