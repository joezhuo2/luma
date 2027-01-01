import { useDeferredValue, useMemo, useState } from "react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useItems, useLoadOnline } from "@/hooks/useItems";
import { fuzzyRank } from "@/lib/search/fuzzy";
import { ITEM_KINDS, itemKey, KINDS, type Item } from "@/lib/items/items";
import { nearestFirst } from "@/lib/items/itemSources";
import { readRecents } from "@/lib/items/recents";

const SHOWN = 40;

export function LinkPicker({ linked, onPick }: { linked: ReadonlySet<string>; onPick: (item: Item) => void }) {
  useLoadOnline(true);
  const { all } = useItems(ITEM_KINDS);
  const [query, setQuery] = useState("");
  const words = useDeferredValue(query.trim());
  const [now] = useState(() => Date.now());
  const near = useMemo(() => nearestFirst(all, readRecents().map(itemKey), now), [all, now]);
  const free = useMemo(() => near.filter((i) => !linked.has(itemKey(i))), [near, linked]);
  const shown = useMemo(() => (words ? fuzzyRank(words, free, (i) => `${i.title} ${KINDS[i.kind].label}`) : free).slice(0, SHOWN), [words, free]);

  return (
    <Command shouldFilter={false} label="Link an item">
      <CommandInput autoFocus value={query} onValueChange={setQuery} placeholder="Search every section" />
      <CommandList className="max-h-72 scrollbar-thin">
        <CommandEmpty>Nothing matches.</CommandEmpty>
        {shown.map((item) => {
          const { icon: Icon, label } = KINDS[item.kind];
          return (
            <CommandItem key={itemKey(item)} value={itemKey(item)} onSelect={() => onPick(item)} className="gap-2">
              <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span className="sr-only">{label}: </span>
              <span data-private className="min-w-0 flex-1 truncate">
                {item.title}
              </span>
              <span data-private className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">
                {item.fact}
              </span>
            </CommandItem>
          );
        })}
      </CommandList>
    </Command>
  );
}
