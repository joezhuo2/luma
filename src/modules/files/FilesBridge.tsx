import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isDesktop } from "@/lib/native/platform";
import { taskbarApi } from "@/modules/taskbar/api";
import type { FilesAction } from "./actions";
import { FILES_ACTION_EVENT } from "./api";
import { errorText } from "@/lib/values";

export function FilesBridge() {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isDesktop()) return;
    const run = async (action: FilesAction) => {
      const value = await (await import("./actions")).runFilesAction(action);
      if (action.type === "vault" || action.type === "file") void queryClient.invalidateQueries({ queryKey: ["vault"] });
      return value;
    };
    const listening = import("@tauri-apps/api/event").then(({ listen }) =>
      listen<{ id: number; action: FilesAction }>(FILES_ACTION_EVENT, ({ payload: { id, action } }) => {
        void run(action).then(
          (value) => taskbarApi.reply(id, value, null),
          (err: unknown) => taskbarApi.reply(id, null, errorText(err)),
        );
      }),
    );
    return () => void listening.then((stop) => stop());
  }, [queryClient]);
  return null;
}
