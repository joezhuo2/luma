import { isDesktop } from "@/lib/native/platform";
import { notifySettings } from "@/lib/settings/notifySettings";

export const staysInLuna = () => isDesktop() && notifySettings.getState().show === "luna";

let permission: Promise<boolean> | null = null;

/** Asks once per session; a refusal is remembered by the OS or browser. */
function ensurePermission(): Promise<boolean> {
  permission ??= (async () => {
    if (isDesktop()) {
      const { isPermissionGranted, requestPermission } = await import("@tauri-apps/plugin-notification");
      if (await isPermissionGranted()) return true;
      return (await requestPermission()) === "granted";
    }
    if (typeof Notification === "undefined") return false;
    if (Notification.permission === "granted") return true;
    if (Notification.permission === "denied") return false;
    return (await Notification.requestPermission()) === "granted";
  })().catch((err) => {
    console.warn("[notifications] permission check failed:", err);
    permission = null;
    return false;
  });
  return permission;
}

/** A Windows notification, or a browser one on the web. Resolves false when it could not be shown. */
export async function showOutside(title: string, body?: string): Promise<boolean> {
  if (!(await ensurePermission())) return false;
  try {
    if (isDesktop()) {
      const { sendNotification } = await import("@tauri-apps/plugin-notification");
      sendNotification({ title, body });
    } else new Notification(title, { body });
    return true;
  } catch (err) {
    console.warn("[notifications] could not show:", err);
    return false;
  }
}
