import { useEffect, useSyncExternalStore } from "react";
import { isDesktop } from "@/lib/native/platform";
import { createPortalUnloader } from "@/lib/portal/portalLifecycle";
import { onPortalEvent, onPortalIcon, prunePortal, unloadPortalApp } from "@/lib/native/portalNative";
import { portal } from "@/lib/portal/portalStore";
import { perfSettings } from "@/lib/settings/perfSettings";

let sessionStarted = false;

/** Closes hidden apps that have "Keep loaded in background" off. */
export const portalUnloader = createPortalUnloader({
  getApps: () => portal.getState().apps,
  getDelay: () => perfSettings.getState().unloadDelay,
  unload: unloadPortalApp,
  onUnloaded: (id) => portal.clearBadge(id),
});

/**
 * Runs once per app session, on the first Portal visit (desktop only): starts
 * listening for page titles, which drive the unread badges from then on even
 * while another tab is open, and deletes data left by removed apps.
 */
export function startPortalSession() {
  if (sessionStarted || !isDesktop()) return;
  sessionStarted = true;
  onPortalEvent((event) => portal.setTitle(event.id, event.title));
  onPortalIcon((event) => portal.setIcon(event.id, event.icon));
  // Toggling "Keep loaded" (even for an app already in the background) or
  // removing an app takes effect at once; a new delay restarts the countdowns.
  portal.subscribe(portalUnloader.sync);
  let delay = perfSettings.getState().unloadDelay;
  perfSettings.subscribe(() => {
    if (perfSettings.getState().unloadDelay === delay) return;
    delay = perfSettings.getState().unloadDelay;
    portalUnloader.restart();
  });
  prunePortal(portal.getState().apps.map((a) => a.id)).catch((err) => console.warn("[portal] prune failed", err));
}

/** Subscribe a component to the shared Portal store. */
export function usePortal() {
  return useSyncExternalStore(portal.subscribe, portal.getState);
}

/**
 * Hides the Portal's native webview while `open` is true. Native webviews draw
 * above all page content, so any dialog or menu that can sit over the Portal
 * frame needs this to be visible.
 */
export function usePortalOcclusion(open: boolean) {
  useEffect(() => {
    if (!open) return;
    return portal.occlude();
  }, [open]);
}
