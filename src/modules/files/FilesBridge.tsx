import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isDesktop } from "@/lib/native/platform";
import { answerActions } from "@/modules/taskbar/answerActions";
import type { FilesAction } from "./actions";
import { FILES_ACTION_EVENT } from "./api";

export function FilesBridge() {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isDesktop()) return;
    const run = async (action: FilesAction) => {
      const value = await (await import("./actions")).runFilesAction(action);
      if (action.type === "vault" || action.type === "file") void queryClient.invalidateQueries({ queryKey: ["vault"] });
      return value;
    };
    return answerActions(FILES_ACTION_EVENT, run);
  }, [queryClient]);
  return null;
}
