import { toast } from "sonner";
import { notifyAll, playNotificationSound, takeUnsent, type PlannedAlert } from "@/lib/app/notifications";
import { isQuiet, notifySettings } from "@/lib/settings/notifySettings";

const TOAST_MS = 30_000;

export function announce(id: string, alerts: PlannedAlert[], onOpen?: () => void) {
  if (alerts.length === 0 || isQuiet(notifySettings.getState(), new Date())) return;
  const fresh = takeUnsent(alerts);
  if (fresh.length === 0) return;
  const [first] = fresh;
  toast(fresh.length > 1 ? `${first.title} +${fresh.length - 1} more` : first.title, {
    id,
    description: first.body,
    duration: TOAST_MS,
    ...(onOpen && { action: { label: "Open", onClick: onOpen } }),
  });
  if (document.hasFocus()) playNotificationSound(first.key);
  else notifyAll(fresh);
}
