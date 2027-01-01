import { createContext, useContext, useEffect, type MouseEvent, type ReactNode } from "react";
import type { CardDef, CardProps } from "@/components/cards/card";
import { LazyList } from "@/components/ui/lazy-list";
import { PillTabs } from "@/components/ui/pill-tabs";
import { arrange, cardLayouts, isHidden } from "@/lib/cards/cardLayout";

export type PageSlots = Record<string, (card: CardProps) => ReactNode>;
export const PageCards = createContext<PageSlots | null>(null);

function keepTextMenu(e: MouseEvent) {
  if ((e.target as Element).closest("input, textarea") || window.getSelection()?.toString()) e.stopPropagation();
}

export function PageCard({ id, fallback, ...card }: CardProps & { id: string; fallback?: ReactNode }) {
  const slot = useContext(PageCards)?.[id];
  if (!slot) return <>{fallback}</>;
  return (
    <div className="h-full" onContextMenu={keepTextMenu}>
      {slot(card)}
    </div>
  );
}

export function reveal(page: string, cards: readonly CardDef[], id: string, focus = false) {
  const layout = cardLayouts.get(page);
  const card = cards.find((c) => c.id === id);
  if (!card || !isHidden(layout, card)) return;
  cardLayouts.show(page, id, arrange(layout, cards), card.defaultSize);
  window.setTimeout(() => {
    const tile = document.querySelector(`[data-card="${id}"]`);
    tile?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    const box = focus && tile?.querySelector("textarea");
    if (!box) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
  }, 0);
}

interface ChatStore {
  subscribe: (listener: () => void) => () => void;
  get: () => { focus: number; live: object | null };
}

export function useRevealChat(store: ChatStore, page: string, cards: readonly CardDef[]) {
  useEffect(() => {
    let { focus, live } = store.get();
    return store.subscribe(() => {
      const now = store.get();
      const asked = now.focus !== focus;
      const started = !!now.live && !live;
      ({ focus, live } = now);
      if (asked || started) reveal(page, cards, "chat", asked);
    });
  }, [store, page, cards]);
}

export function TabbedList<T extends string>({ label, notice, tabs, value, onChange, children }: { label: string; notice?: ReactNode; tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col gap-3">
      {notice}
      <PillTabs<T> even label={label} value={value} onChange={onChange} items={tabs} />
      <div key={value} role="tabpanel" aria-label={tabs.find((t) => t.id === value)?.label} className="min-h-24 flex-1 overflow-y-auto overscroll-auto scrollbar-thin">
        {children}
      </div>
    </div>
  );
}

export const Rows = ({ rows, empty }: { rows: ReactNode[]; empty?: string }) => (rows.length ? <LazyList className="h-full" rows={rows} /> : <p className="text-sm text-muted-foreground">{empty}</p>);
