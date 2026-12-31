import { useMemo, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { Link2, Plus, X } from "lucide-react";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAppActions, useTasks } from "@/contexts/AppContext";
import { useLinkActions, useRelated, type RelatedLink } from "@/hooks/useItemLinks";
import { useItems } from "@/hooks/useItems";
import { itemKey, KINDS, type Item, type ItemKind, type ItemRef } from "@/lib/items";
import { openItem } from "@/lib/openItem";
import { undoToast } from "@/lib/undo";
import { cn } from "@/lib/utils";
import { ItemHint } from "./Hints";
import { LinkPicker } from "./LinkPicker";
import { SendTo } from "./SendTo";

interface Props {
  item: Item;
  leave?: () => boolean;
}

const ROW = "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left text-sm";

function RelatedRow({ other, fact, gone, onOpen, onRemove }: { other: ItemRef; fact?: string; gone: boolean; onOpen: () => void; onRemove: () => void }) {
  const { icon: Icon, label } = KINDS[other.kind];
  const title = other.title || label;
  const body = (
    <>
      <Icon className={cn("h-4 w-4 shrink-0", gone ? "text-muted-foreground" : "text-primary")} aria-hidden />
      <span className="sr-only">{label}: </span>
      <span data-private className={cn("min-w-0 flex-1 truncate", gone && "text-muted-foreground line-through")}>
        {title}
      </span>
      <span data-private={gone ? undefined : true} className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">
        {gone ? "Gone" : fact}
      </span>
    </>
  );
  return (
    <m.li layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="flex items-center gap-1">
      {gone ? (
        <div className={ROW}>{body}</div>
      ) : (
        <button type="button" onClick={onOpen} className={cn(ROW, "transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:bg-primary/20")}>
          {body}
        </button>
      )}
      <IconButton icon={X} label="Remove the link" variant="ghost" aria-label={`Remove the link to ${title}`} className="shrink-0 text-muted-foreground" onClick={onRemove} />
    </m.li>
  );
}

function useOwnNoteTasks(item: ItemRef) {
  const tasks = useTasks();
  const { updateTask } = useAppActions();
  return useMemo(() => {
    if (item.kind !== "note") return [];
    return tasks
      .filter((t) => t.notePath === item.id)
      .map((t) => ({
        other: { kind: "task" as const, id: t.id, title: t.name },
        remove: async () => {
          if (await updateTask(t.id, { notePath: undefined })) undoToast("Link removed", () => void updateTask(t.id, { notePath: item.id }));
        },
      }));
  }, [tasks, updateTask, item.kind, item.id]);
}

export function RelatedList({ item, leave }: Props) {
  const [picking, setPicking] = useState(false);
  const { links, loading, failed, retry } = useRelated(item);
  const { add, remove } = useLinkActions();
  const own = useOwnNoteTasks(item);
  const kinds = useMemo(() => [...new Set<ItemKind>([item.kind, ...links.map((l) => l.other.kind), ...own.map((o) => o.other.kind)])], [item.kind, links, own]);
  const { find, gone } = useItems(kinds);
  const full = find(item) ?? item;
  const rows = useMemo(() => {
    const saved = links.map(({ link, other }: RelatedLink) => ({ other, remove: () => remove(link) }));
    const have = new Set(links.map((l) => itemKey(l.other)));
    return [...own.filter((o) => !have.has(itemKey(o.other))), ...saved];
  }, [links, own, remove]);
  const linked = useMemo(() => new Set([itemKey(item), ...rows.map((r) => itemKey(r.other))]), [item, rows]);

  return (
    <section aria-label="Related" className="space-y-1">
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">Related</h3>
        <SendTo item={full} leave={leave} />
        <Popover open={picking} onOpenChange={setPicking}>
          <PopoverTrigger asChild>
            <IconButton icon={Plus} label="Link an item" variant="ghost" className="shrink-0 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-0" data-popup>
            <LinkPicker
              linked={linked}
              onPick={(picked) => {
                setPicking(false);
                void add(full, picked);
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
      <ItemHint item={full} leave={leave} />
      {loading ? (
        <SkeletonLines count={1} />
      ) : failed ? (
        <p role="alert" className="text-xs text-destructive">
          The links could not be read.{" "}
          <button type="button" className="underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60" onClick={() => void retry()}>
            Try again
          </button>
        </p>
      ) : rows.length ? (
        <ul className="max-h-60 overflow-y-auto scrollbar-thin">
          <AnimatePresence initial={false}>
            {rows.map(({ other, remove: drop }) => {
              const live = find(other);
              return (
                <RelatedRow
                  key={itemKey(other)}
                  other={live ?? other}
                  fact={live?.fact}
                  gone={gone(other)}
                  onOpen={() => {
                    if (!leave || leave()) openItem(live ?? other);
                  }}
                  onRemove={() => void drop()}
                />
              );
            })}
          </AnimatePresence>
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Nothing linked yet.</p>
      )}
    </section>
  );
}

export function ItemActions({ item, leave, className }: Props & { className?: string }) {
  const { links } = useRelated(item);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <GlassTip label="Related and send to" hint={links.length ? `${links.length} linked` : undefined}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={links.length ? `Related items and send to for ${item.title}, ${links.length} linked` : `Related items and send to for ${item.title}`}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "shrink-0 rounded-md p-1 transition-[color,transform] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 motion-safe:active:scale-75",
              links.length ? "text-primary" : "text-muted-foreground",
              className,
            )}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        </PopoverTrigger>
      </GlassTip>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-3" onClick={(e) => e.stopPropagation()}>
        <RelatedList
          item={item}
          leave={() => {
            if (leave && !leave()) return false;
            setOpen(false);
            return true;
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
