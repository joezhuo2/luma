import type { ItemKind } from "@/lib/items/items";
import { ItemActions } from "@/components/links/Related";

export function ItemNoteLink({ kind, itemId, title, meta, className }: { kind: ItemKind; itemId: string; title: string; meta?: Record<string, string>; className?: string }) {
  return <ItemActions item={{ kind, id: itemId, title, meta }} className={className} />;
}
