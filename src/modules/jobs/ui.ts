import { useContext } from "react";
import { toast } from "@/lib/app/toast";
import { appUi } from "@/lib/app/appUi";
import { isInstalled } from "@/lib/settings/installedModules";
import { isDesktop, openExternal } from "@/lib/native/platform";
import { errorText } from "@/modules/observatory/errorText";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";

export const PROSE = "prose prose-invert prose-sm max-w-none break-words prose-headings:text-sm prose-headings:tracking-tight prose-a:text-primary";

export const ROW = "rounded-lg px-2 py-2 text-left transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

export function openLink(url: string) {
  if (!/^https?:\/\//i.test(url)) return void toast.error("That link does not start with http");
  if (!isDesktop()) return void window.open(url, "_blank", "noopener");
  openExternal(url).catch((err) => toast.error("Could not open the link", { description: errorText(err) }));
}

export function useOpenNote() {
  const navigate = useContext(NoteNavigateContext);
  return (path: string) => {
    if (!isInstalled("archive")) return void toast.error("Install The Archive in Settings, Packages to open notes");
    appUi.setSelectedNotePath(path);
    navigate?.("archive");
  };
}
