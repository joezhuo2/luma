import type { SlotSearch } from "@/components/palette/useEventSearch";
import { formatSnoozeDate } from "@/lib/tasks/snooze";
import { appUi } from "@/lib/app/appUi";
import { toLocalDateStr } from "@/lib/utils";
import type { TabId } from "@/components/layout/Navigation";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { ArrowRight, CalendarSearch } from "lucide-react";
import { formatEstimate } from "@/lib/tasks/capacity";
import { FREE_SLOT_DAYS } from "@/lib/tasks/freeSlot";
import { fromMinutes } from "@/lib/calendar/timeGrid";
import { ITEM, ItemIcon } from "@/components/palette/parts";

function slotDay(date: string) {
  const today = toLocalDateStr();
  const tomorrow = toLocalDateStr(new Date(Date.now() + 86400000));
  return date === today ? "Today" : date === tomorrow ? "Tomorrow" : formatSnoozeDate(date, today);
}

export function FreeSlotCommand({ slot, onClose, onNavigate }: { slot: SlotSearch; onClose: () => void; onNavigate: (tab: TabId) => void }) {
  const { minutes, days, loading, connected, free, capacity } = slot;
  const pick = () => {
    if (!free) return onClose();
    if (connected) {
      appUi.setNewEventSlot({ date: free.date, start: fromMinutes(free.start), end: fromMinutes(free.end) });
      appUi.setShowEventForm(true);
    }
    onNavigate("calendar");
  };
  return (
    <CommandGroup heading="The Horizon">
      <CommandItem value="free-slot" onSelect={pick} className={ITEM}>
        <ItemIcon icon={CalendarSearch} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">
            {loading
              ? `Looking for a free ${formatEstimate(minutes)} block…`
              : free
                ? `Next free ${formatEstimate(minutes)}: ${slotDay(free.date)}, ${fromMinutes(free.start)}–${fromMinutes(free.end)}`
                : `No free ${formatEstimate(minutes)} block in the next ${days === 1 ? "day" : `${days ?? FREE_SLOT_DAYS} days`}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {!loading && !connected
              ? "Work day only: connect Google Calendar to skip your events"
              : free
                ? "Create an event in that slot"
                : `Within your work day, ${capacity.dayStart}–${capacity.dayEnd} (Settings → The Engine)`}
          </p>
        </div>
        <ArrowRight className="w-4 h-4 text-muted-foreground/40" />
      </CommandItem>
    </CommandGroup>
  );
}
