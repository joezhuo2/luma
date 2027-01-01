import { fetchAiStatus, streamRun, type ClaudeRunEvent } from "@/lib/ai/ai";
import { assistantSettings, type AssistantAi } from "@/lib/settings/assistantSettings";
import { vaultFolder } from "./routine";
import { projectFolders } from "./settings";

interface Ask {
  mode: "draft" | "chat";
  folder: string;
  text: string;
  images?: string[];
  onEvent?: (e: ClaudeRunEvent) => void;
  signal?: AbortSignal;
  chat?: string;
  once?: boolean;
}

export const onClaudeCode = async (ai: AssistantAi) => ai.provider === "claude" && (await fetchAiStatus().then((s) => s.claude.subscription, () => false));

const ownModel = () => assistantSettings.getState().features.signal?.aiModel ?? "";

export async function askInVault({ onEvent, signal, chat, ...ask }: Ask): Promise<string> {
  let answer = "";
  await streamRun(
    { ...ask, dir: await vaultFolder(), session: crypto.randomUUID(), resume: false, projects: projectFolders.get(), model: ownModel() },
    (e) => {
      if (e.type === "done") answer = e.text;
      onEvent?.(e);
    },
    signal,
    chat,
  );
  return answer;
}
