import { AnimatePresence, m } from "framer-motion";
import { Lightbulb, X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import type { Hint } from "@/lib/items/hints";
import { hintStore, useHintIndex } from "@/lib/items/hintStore";
import { itemKey, type Item } from "@/lib/items/items";
import { openItem } from "@/lib/items/openItem";
import { sendTo } from "@/lib/items/sendTo";
import { undoToast } from "@/lib/app/undo";
import type { TabId } from "@/modules/registry";

const NONE: Hint[] = [];

function HintLine({ hint, item, named, leave }: { hint: Hint; item?: Item; named?: boolean; leave?: () => boolean }) {
  const act = () => {
    if (hint.send) return void sendTo(hint.send, item ?? hint.item, leave);
    const target = hint.open ?? (named ? hint.item : null);
    if (target && (!leave || leave())) openItem(target);
  };
  const acts = !!hint.send || !!hint.open || !!named;
  const text = (
    <span data-private title={hint.text} className="block truncate">
      {named && <span className="text-foreground">{hint.item.title}: </span>}
      {hint.text}
    </span>
  );
  return (
    <m.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Lightbulb className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
        {acts ? (
          <button type="button" onClick={act} className="min-w-0 flex-1 rounded-md text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:opacity-80">
            {text}
          </button>
        ) : (
          <div className="min-w-0 flex-1">
            {text}
          </div>
        )}
        <IconButton
          icon={X}
          label="Do not show this again"
          variant="ghost"
          className="shrink-0"
          onClick={() => {
            hintStore.dismiss(hint.id);
            undoToast("Hint dismissed", () => hintStore.restore(hint.id));
          }}
        />
      </div>
    </m.div>
  );
}

export function ItemHint({ item, leave }: { item: Item; leave?: () => boolean }) {
  const hint = useHintIndex((i) => i.byItem.get(itemKey(item)));
  return <AnimatePresence initial={false}>{hint && <HintLine key={hint.id} hint={hint} item={item} leave={leave} />}</AnimatePresence>;
}

export function PageHints({ page }: { page: TabId }) {
  const hints = useHintIndex((i) => i.byPage.get(page) ?? NONE);
  return (
    <div role="status" aria-label="Hints" className={hints.length ? "space-y-1" : undefined}>
      <AnimatePresence initial={false}>
        {hints.map((h) => (
          <HintLine key={h.id} hint={h} named />
        ))}
      </AnimatePresence>
    </div>
  );
}
