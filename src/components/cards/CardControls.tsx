import { Check, Eye, LayoutGrid, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { GLASS_ICON_BUTTON, IconButton } from "@/components/ui/icon-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { arrange, cardLayouts, COLS, isHidden, useCardEditing, useCardLayout } from "@/lib/cardLayout";
import type { CardDef } from "./card";
import { useColumns } from "./useColumns";

export function CardControls({ page, cards }: { page: string; cards: readonly CardDef[] }) {
  const layout = useCardLayout(page);
  const editing = useCardEditing(page);
  const narrow = useColumns() < COLS;
  const hidden = cards.filter((c) => isHidden(layout, c));

  const reset = () => {
    cardLayouts.reset(page, cards.map((c) => c.id));
    toast.success("Layout reset", { action: { label: "Undo", onClick: () => cardLayouts.set(page, layout) } });
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {editing && (
        <>
          {narrow && <p className="text-xs text-muted-foreground">Widen the window to move or resize cards.</p>}
          {hidden.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton icon={Plus} label="Show a hidden card" className={GLASS_ICON_BUTTON} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {hidden.map((c) => (
                  <DropdownMenuItem key={c.id} className="gap-2" onSelect={() => cardLayouts.show(page, c.id, arrange(layout, cards), c.startHidden ? c.defaultSize : undefined)}>
                    <Eye className="h-4 w-4" />
                    Show {c.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <IconButton icon={RotateCcw} label="Reset layout" onClick={reset} className={GLASS_ICON_BUTTON} />
        </>
      )}
      <IconButton icon={editing ? Check : LayoutGrid} label={editing ? "Finish editing" : "Edit layout"} onClick={() => cardLayouts.setEditing(editing ? null : page)} className={GLASS_ICON_BUTTON} />
    </div>
  );
}
