import { fetchAiStatus, streamRun, type ClaudeRunEvent, type ClaudeRunInput } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { claudeFor, type AiTaskId } from "@/lib/settings/taskAi";
import { allFolders, type SignalFolders } from "./folders";
import { vaultFolder } from "./routine";
import { projectFolders } from "./settings";

interface Ask {
  mode: "draft";
  folders: SignalFolders;
  text: string;
  signal?: AbortSignal;
}

export const onClaudeCode = async (ai: AssistantAi) => ai.provider === "claude" && (await fetchAiStatus().then((s) => s.claude.subscription, () => false));

export const runBasics = async (folders: SignalFolders, task: AiTaskId): Promise<Pick<ClaudeRunInput, "dir" | "folder" | "folders" | "projects" | "model" | "effort">> => ({
  dir: await vaultFolder(),
  folder: folders.shared,
  folders: allFolders(folders),
  projects: projectFolders.get(),
  ...claudeFor(task),
});

export async function askInVault({ folders, signal, ...ask }: Ask): Promise<string> {
  let answer = "";
  await streamRun(
    { ...(await runBasics(folders, "signal-drafts")), ...ask, session: crypto.randomUUID(), resume: false },
    (e: ClaudeRunEvent) => {
      if (e.type === "done") answer = e.text;
    },
    signal,
  );
  return answer;
}
