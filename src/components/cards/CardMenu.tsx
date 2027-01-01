import { useRef, type ReactElement, type ReactNode } from "react";
import { EyeOff, LayoutGrid, Pin, PinOff, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cardPins, usePins, type Pin as SavedPin } from "@/lib/cards/cardPins";
import type { CardDef } from "./card";

type Pinnable = Pick<CardDef, "id" | "label" | "defaultSize" | "pinSize">;

const ITEM = "gap-2";
const ICON = "h-4 w-4";

export function PinItem({ page, card }: { page: string; card: Pinnable }) {
  const pinned = usePins().some((p) => p.page === page && p.id === card.id);
  const pin = { page, id: card.id, label: card.label, size: card.pinSize ?? card.defaultSize } as SavedPin;
  return (
    <ContextMenuItem
      className={ITEM}
      onSelect={() => {
        if (pinned) cardPins.remove(pin);
        else cardPins.add(pin);
        toast.success(pinned ? `${card.label} is off your home screen` : `${card.label} is on your home screen`);
      }}
    >
      {pinned ? <PinOff className={ICON} /> : <Pin className={ICON} />}
      {pinned ? "Unpin from home" : "Pin to home"}
    </ContextMenuItem>
  );
}

export function PinMenu({ page, card, children }: { page: string; card: Pinnable; children: ReactElement }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <PinItem page={page} card={card} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function CardMenu({
  page,
  card,
  editing,
  onSettings,
  onHide,
  onEdit,
  children,
}: {
  page: string;
  card: CardDef;
  editing: boolean;
  onSettings: () => void;
  onHide: () => void;
  onEdit: () => void;
  children: ReactNode;
}) {
  const settings = useRef(false);
  const pin = page === "home" ? cardPins.find(card.id) : null;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(e) => {
          if (!settings.current) return;
          settings.current = false;
          e.preventDefault();
          onSettings();
        }}
      >
        <ContextMenuItem className={ITEM} onSelect={() => (settings.current = true)}>
          <SlidersHorizontal className={ICON} />
          Card settings
        </ContextMenuItem>
        {pin ? <PinItem page={pin.page} card={{ ...pin, defaultSize: pin.size }} /> : card.pinnable && <PinItem page={page} card={card} />}
        {!pin && (
          <ContextMenuItem className={ITEM} onSelect={onHide}>
            <EyeOff className={ICON} />
            Hide card
          </ContextMenuItem>
        )}
        <ContextMenuItem className={ITEM} onSelect={onEdit}>
          <LayoutGrid className={ICON} />
          {editing ? "Finish editing" : "Edit layout"}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
