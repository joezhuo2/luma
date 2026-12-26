import { appUi } from "@/lib/appUi";
import { openTerminal, writeTerminal } from "@/lib/terminalNative";

export async function openClaudeLogin(): Promise<void> {
  const { id } = await openTerminal(80, 24);
  await writeTerminal(id, "claude auth login\r");
  appUi.setTerminalTarget(id);
}
