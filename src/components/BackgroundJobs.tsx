import { useOneBoxWindow } from "@/hooks/useOneBox";
import { useInstalledModules } from "@/lib/settings/installedModules";
import { useOrbitStore } from "@/lib/orbit/orbitStore";
import HintRunner from "@/components/HintRunner";
import LoginAlerts from "@/components/LoginAlerts";
import NotificationScheduler from "@/components/NotificationScheduler";
import MailAutoFetch from "@/modules/mail/MailAutoFetch";
import VaultAutomation from "@/modules/financials/VaultAutomation";
import WishlistAutomation from "@/modules/financials/wishlist/WishlistAutomation";
import HabitAutoTicks from "@/modules/orbit/HabitAutoTicks";
import OrbitAutoExport from "@/modules/orbit/OrbitAutoExport";
import OrbitDailyAutoSave from "@/modules/orbit/OrbitDailyAutoSave";
import PostReminder from "@/modules/posts/PostReminder";
import type { TabId } from "@/components/layout/Navigation";

/** Everything that runs without a page of its own. Loaded after the first paint, so it never slows the start. */
export default function BackgroundJobs({ onOpen }: { onOpen: (tab: TabId) => void }) {
  useOneBoxWindow();
  const { uninstalled } = useInstalledModules();
  const has = (id: TabId) => !uninstalled.includes(id);
  const { autoExport, autoSaveDaily } = useOrbitStore();
  return (
    <>
      {has("orbit") && (
        <>
          {autoExport && <OrbitAutoExport />}
          {autoSaveDaily && <OrbitDailyAutoSave />}
          <HabitAutoTicks />
        </>
      )}
      {has("financials") && <VaultAutomation />}
      {has("financials") && <WishlistAutomation />}
      <HintRunner />
      <NotificationScheduler />
      <LoginAlerts onOpen={onOpen} />
      {has("mail") && <MailAutoFetch />}
      {has("posts") && <PostReminder />}
    </>
  );
}
