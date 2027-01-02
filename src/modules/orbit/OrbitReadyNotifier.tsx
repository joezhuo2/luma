import { useEffect } from "react";
import { toast } from "@/lib/app/toast";
import { useNow } from "@/hooks/useOrbitReview";
import { notify, playNotificationSound } from "@/lib/app/notifications";
import { staysInLuna } from "@/lib/app/outside";
import { isQuiet, useNotifySettings } from "@/lib/settings/notifySettings";
import { periodLabel, readyTitle, reviewsToAnnounce } from "@/lib/orbit/orbitReview";
import { orbitStore, useOrbitStore } from "@/lib/orbit/orbitStore";
import { useVaultNotes } from "@/hooks/useVault";
import { dayDrafts, daysToOffer, offerLabel, useDayDrafts } from "@/modules/orbit/draftDays";

/** One toast at a time: a second one (or React's dev double effect) replaces it. */
export const ORBIT_READY_TOAST_ID = "orbit-review-ready";
export const DAY_READY_TOAST_ID = "orbit-day-ready";

/** Long enough to still be there when the window comes back from the tray. */
const TOAST_MS = 30_000;

/**
 * Announces a weekly, monthly or yearly review once, when it becomes ready
 * (6 PM on its last day) or on the next launch if it was not opened by then.
 * Reviews that turn ready together share one toast. An in-app toast with
 * **Open**, plus a native notification while Luna is not focused.
 * Silent while Settings → Notifications → Orbit reviews or Do Not Disturb
 * says so; a review still unopened once they allow it again is announced then.
 * A day waiting to be written up (at 8 PM, or the next morning) is announced
 * the same way, once, under the same switches, when there is a vault for it.
 * Renders nothing; mounted while signed in.
 */
export default function OrbitReadyNotifier({ onOpen }: { onOpen: () => void }) {
  const now = useNow();
  const { seen, notified } = useOrbitStore();
  const settings = useNotifySettings();
  const allowed = settings.reviews && !isQuiet(settings, now);
  const due = allowed ? reviewsToAnnounce(now, seen, notified) : [];
  const dueKey = due.map((period) => `${period.kind}:${period.key}`).join(",");

  useEffect(() => {
    if (due.length === 0) return;
    orbitStore.markNotified(due);
    const title = readyTitle(due.map((period) => period.kind));
    const body = due.map(periodLabel).join(" · ");
    const first = due[0].kind;
    toast(title, {
      id: ORBIT_READY_TOAST_ID,
      description: body,
      duration: TOAST_MS,
      action: {
        label: "Open",
        onClick: () => {
          // The Orbit opens on the latest ready review of the kind it shows.
          orbitStore.setView(first);
          orbitStore.land(null);
          onOpen();
        },
      },
    });
    // While the window has focus the toast and the nav dot already say it.
    if (!document.hasFocus() && !staysInLuna()) void notify({ title, body, key: "review" });
    else playNotificationSound("review");
    // `dueKey` names `due`; a fresh array with the same periods is not news.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueKey]);

  const drafts = useDayDrafts();
  const offered = allowed && drafts.on ? daysToOffer(now, drafts)[0] : undefined;
  const newDay = offered && offered > (drafts.announced ?? "") ? offered : undefined;
  const vaultReady = useVaultNotes({ limit: 1_000_000 }, !!newDay).isSuccess;
  const day = vaultReady ? newDay : undefined;
  useEffect(() => {
    if (!day) return;
    dayDrafts.announce(day);
    const title = `${offerLabel(day, now)} is ready to write up`;
    const body = "Fix the draft, tap a mood and save it to your daily note.";
    toast(title, {
      id: DAY_READY_TOAST_ID,
      description: body,
      duration: TOAST_MS,
      action: {
        label: "Open",
        onClick: () => {
          orbitStore.land(null);
          onOpen();
        },
      },
    });
    if (!document.hasFocus() && !staysInLuna()) void notify({ title, body, key: "review" });
    else playNotificationSound("review");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  return null;
}
