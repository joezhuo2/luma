import type { AiPlan } from "@/lib/ai/ai";
import { openTerminalWindow } from "@/lib/native/terminalNative";

const COMMAND: Record<AiPlan, string> = { claude: "claude auth login", codex: "codex login", gemini: "agy login" };

export function loginCommand(plan: AiPlan, env: Record<string, string>, windows: boolean): string {
  const vars = Object.entries(env);
  if (!windows) return [...vars.map(([k, v]) => `${k}='${v.replace(/'/g, "'\\''")}'`), COMMAND[plan]].join(" ");
  return [...vars.map(([k, v]) => `$env:${k}='${v.replace(/['’]/g, "$&$&")}'`), COMMAND[plan], ...vars.map(([k]) => `Remove-Item Env:${k}`)].join("; ");
}

export function openPlanLogin(plan: AiPlan, env: Record<string, string>): Promise<void> {
  return openTerminalWindow({ shell: "powershell", run: loginCommand(plan, env, navigator.userAgent.includes("Windows")) });
}
