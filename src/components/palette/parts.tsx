import { CommandGroup, CommandItem, CommandSeparator } from "@/components/ui/command";
import type { ElementType, ReactNode } from "react";

export const ITEM = "flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer";

export function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export function ItemIcon({ icon: Icon, alt, shrink }: { icon: ElementType; alt?: boolean; shrink?: boolean }) {
  return (
    <div className={`${alt ? "search-overlay-icon-alt" : "search-overlay-icon"} flex items-center justify-center w-8 h-8 rounded-lg${shrink ? " shrink-0" : ""}`}>
      <Icon className="w-4 h-4" />
    </div>
  );
}

export function LineItem({ value, onSelect, icon, alt, title, hint }: { value: string; onSelect: () => void; icon: ElementType; alt?: boolean; title: string; hint: string }) {
  return (
    <CommandItem value={value} onSelect={onSelect} className={ITEM}>
      <ItemIcon icon={icon} alt={alt} />
      <span className="text-sm font-medium">{title}</span>
      <span className="ml-auto text-xs text-muted-foreground">{hint}</span>
    </CommandItem>
  );
}

export function ResultItem({ value, onSelect, icon, title, detail, open }: { value: string; onSelect: () => void; icon: ElementType; title: string; detail: string; open?: boolean }) {
  return (
    <CommandItem value={value} onSelect={onSelect} className={ITEM}>
      <ItemIcon icon={icon} alt shrink />
      <div className="flex-1 min-w-0" data-private={!open || undefined}>
        <p className="text-sm font-medium truncate">{title}</p>
        <p className="text-xs text-muted-foreground truncate">{detail}</p>
      </div>
    </CommandItem>
  );
}

export function ResultGroup({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <>
      <CommandSeparator className="my-1" />
      <CommandGroup heading={heading}>{children}</CommandGroup>
    </>
  );
}
