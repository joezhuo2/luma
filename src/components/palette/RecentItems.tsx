import { type Task, useTaskCategories, useTasks } from "@/contexts/AppContext";
import { openTask } from "@/lib/items/openItem";
import type { TabId } from "@/components/layout/Navigation";
import { CommandItem } from "@/components/ui/command";
import { BookOpen, CalendarDays, CheckCircle2, History } from "lucide-react";
import type { RecentItem } from "@/lib/items/recents";
import { ITEM, ItemIcon, ResultGroup, shortDate } from "@/components/palette/parts";
import type { ElementType } from "react";

const RECENT_MODULE: Record<RecentItem["kind"], TabId> = {
  task: "tasks",
  note: "archive",
  event: "calendar",
};

const RECENT_ICONS: Record<RecentItem["kind"], ElementType> = {
  task: CheckCircle2,
  note: BookOpen,
  event: CalendarDays,
};

export function RecentItems({ recents, on, onNote, onEvent, onClose }: { recents: RecentItem[]; on: (id: TabId) => boolean; onNote: (path: string) => void; onEvent: (event: { id: string; calendarId: string; startDate: string }) => void; onClose: () => void }) {
  const tasks = useTasks();
  const taskCategories = useTaskCategories();
  // Tasks come from the live list, so a deleted one drops out and a renamed
  // one shows its new name.
  const recentRows = recents.flatMap((item): { item: RecentItem; title: string; task?: Task }[] => {
    if (!on(RECENT_MODULE[item.kind])) return [];
    if (item.kind !== "task") return [{ item, title: item.title }];
    const task = tasks.find((t) => t.id === item.id);
    return task ? [{ item, title: task.name, task }] : [];
  });
  if (recentRows.length === 0) return null;

  const handleOpenRecent = (item: RecentItem, task?: Task) => {
    if (item.kind === "task") {
      if (!task) return;
      onClose();
      openTask(task);
    } else if (item.kind === "note") {
      onNote(item.id);
    } else {
      onEvent({ id: item.id, calendarId: item.calendarId, startDate: item.date });
    }
  };

  const recentHint = (item: RecentItem, task?: Task) => {
    if (item.kind === "task") return `Task · ${taskCategories.find((c) => c.id === task?.categoryId)?.name ?? "Uncategorized"}`;
    if (item.kind === "note") return `Note · ${item.id}`;
    return `Event · ${shortDate(item.date)}`;
  };

  return (
    <ResultGroup heading="Recent">
      {recentRows.map(({ item, title, task }) => {
        const Icon = RECENT_ICONS[item.kind];
        return (
          <CommandItem
            key={`${item.kind}-${item.id}`}
            value={`recent-${item.kind}-${item.id}`}
            onSelect={() => handleOpenRecent(item, task)}
            className={ITEM}
          >
            <ItemIcon icon={Icon} shrink />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{title}</p>
              <p className="text-xs text-muted-foreground truncate">{recentHint(item, task)}</p>
            </div>
            <History className="w-4 h-4 text-muted-foreground/40 shrink-0" />
          </CommandItem>
        );
      })}
    </ResultGroup>
  );
}
