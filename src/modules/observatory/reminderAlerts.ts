import type { PlannedAlert } from "@/lib/app/notifications";
import { toLocalDateStr } from "@/lib/utils";
import { plural } from "@/lib/values";

export function reviewReminderAlerts(due: number, time: string, now: Date): PlannedAlert[] {
  const today = toLocalDateStr(now);
  if (due <= 0 || now.getTime() < new Date(`${today}T${time}:00`).getTime()) return [];
  return [{ key: `observatory-review:${today}`, title: "Time to review", body: `${plural(due, "card")} due in The Observatory` }];
}
