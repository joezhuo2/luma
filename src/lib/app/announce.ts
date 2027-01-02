import { toast } from "@/lib/app/toast";
import { IN_LUNA_MS, notifyAll, playNotificationSound, takeUnsent, type PlannedAlert } from "@/lib/app/notifications";
import { staysInLuna } from "@/lib/app/outside";
import { isDesktop } from "@/lib/native/platform";
import { isQuiet, notifySettings } from "@/lib/settings/notifySettings";

export function announce(id: string, alerts: PlannedAlert[], onOpen?: () => void) {
  if (alerts.length === 0 || isQuiet(notifySettings.getState(), new Date())) return;
  const fresh = takeUnsent(alerts);
  if (fresh.length === 0) return;
  if (!onOpen && isDesktop()) return notifyAll(fresh);
  const [first] = fresh;
  toast(fresh.length > 1 ? `${first.title} +${fresh.length - 1} more` : first.title, {
    id,
    description: first.body,
    duration: IN_LUNA_MS,
    ...(onOpen && { action: { label: "Open", onClick: onOpen } }),
  });
  if (document.hasFocus() || staysInLuna()) playNotificationSound(first.key);
  else notifyAll(fresh);
}
