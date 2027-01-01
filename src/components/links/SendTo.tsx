import { useRef } from "react";
import { Share } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { calendarWasConnected } from "@/hooks/useGoogleCalendar";
import type { Item } from "@/lib/items/items";
import { sendTo, targetsFor } from "@/lib/items/sendTo";
import { cn } from "@/lib/utils";

interface Props {
  item: Item;
  leave?: () => boolean;
  className?: string;
}

export function SendTo({ item, leave, className }: Props) {
  const sent = useRef(false);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <IconButton icon={Share} label="Send to" variant="ghost" aria-label={`Send ${item.title} to`} className={cn("shrink-0 text-muted-foreground", className)} onClick={(e) => e.stopPropagation()} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()} onCloseAutoFocus={(e) => {
          if (sent.current) e.preventDefault();
          sent.current = false;
        }}>
        {targetsFor(item, { calendar: calendarWasConnected() }).map(({ id, label, icon: Icon }) => (
          <DropdownMenuItem key={id} className="gap-2" onSelect={() => void (sent.current = sendTo(id, item, leave))}>
            <Icon className="h-4 w-4 text-primary" aria-hidden />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
