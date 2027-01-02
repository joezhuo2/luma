import { useContext } from "react";
import { X } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { isInstalled } from "@/lib/settings/installedModules";
import { presetFor } from "@/lib/portal/portalApps";
import { portal } from "@/lib/portal/portalStore";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { PLATFORM_LABEL, type Platform } from "./model";

export function SignInToSync({ platforms, onClose }: { platforms: Platform[]; onClose: () => void }) {
  const navigate = useContext(NoteNavigateContext);
  const signIn = (platform: Platform) => {
    if (!isInstalled("portal")) return void toast.error("Install The Portal in Settings, Packages to sign in");
    const app = presetFor(platform);
    if (!app) return;
    portal.add({ id: app.id, name: app.name, url: app.url });
    portal.setActive(app.id);
    navigate?.("portal");
  };
  return (
    <section aria-label="Sign in to sync" className="glass-card flex flex-wrap items-center justify-between gap-3 p-5">
      <p className="min-w-0 flex-1 basis-56 text-sm">Sign in to {platforms.map((p) => PLATFORM_LABEL[p]).join(" and ")} in The Portal, then sync again.</p>
      <div className="flex items-center gap-2">
        {platforms.map((p) => (
          <Button key={p} size="sm" variant="outline" onClick={() => signIn(p)}>
            Open {PLATFORM_LABEL[p]}
          </Button>
        ))}
        <IconButton icon={X} label="Close" variant="ghost" onClick={onClose} />
      </div>
    </section>
  );
}
