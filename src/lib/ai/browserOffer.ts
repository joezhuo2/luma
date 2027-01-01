import { fetchAiStatus } from "@/lib/ai/ai";
import { browserDesk } from "@/lib/ai/claudeBrowser";

export async function offerBrowser(chat: string, title: string, detail: string, signal: AbortSignal): Promise<boolean> {
  const rule = await fetchAiStatus().then(
    (s) => s.claude.browser ?? "never",
    () => null,
  );
  return rule === "never" && browserDesk.offer(chat, title, detail, signal);
}
