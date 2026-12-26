import type { AiPlan } from "@/lib/ai";
import { appUi } from "@/lib/appUi";
import { openTerminal, writeTerminal } from "@/lib/terminalNative";

const COMMAND: Record<AiPlan, string> = { claude: "claude auth login", codex: "codex login", gemini: "agy login" };

export function loginCommand(plan: AiPlan, env: Record<string, string>, windows: boolean): string {
  const vars = Object.entries(env);
  if (!windows) return [...vars.map(([k, v]) => `${k}='${v.replace(/'/g, "'\\''")}'`), COMMAND[plan]].join(" ");
  return [...vars.map(([k, v]) => `$env:${k}='${v.replace(/['’]/g, "$&$&")}'`), COMMAND[plan], ...vars.map(([k]) => `Remove-Item Env:${k}`)].join("; ");
}

export async function openPlanLogin(plan: AiPlan, env: Record<string, string>): Promise<void> {
  const { id } = await openTerminal(80, 24);
  await writeTerminal(id, `${loginCommand(plan, env, navigator.userAgent.includes("Windows"))}\r`);
  appUi.setTerminalTarget(id);
}
