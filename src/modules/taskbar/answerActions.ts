import { errorText } from "@/lib/values";
import { taskbarApi } from "./api";

export function answerActions<Action>(event: string, run: (action: Action) => Promise<unknown>) {
  const listening = import("@tauri-apps/api/event").then(({ listen }) =>
    listen<{ id: number; action: Action }>(event, ({ payload: { id, action } }) => {
      void run(action).then(
        (value) => taskbarApi.reply(id, value, null),
        (err: unknown) => taskbarApi.reply(id, null, errorText(err)),
      );
    }),
  );
  return () => void listening.then((stop) => stop());
}
