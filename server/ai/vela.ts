import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { AiError } from "./errors";

const START_TIMEOUT = 20_000;
export const NO_VELA = "Vela was not found. Enter the path of vela.exe in Settings, AI, Vela program.";
export const NO_START = "Vela did not start. Open Vela yourself, then ask again.";

const isVela = (file: string) => path.isAbsolute(file) && /^vela(\.exe)?$/i.test(path.basename(file)) && existsSync(file);

export function cleanVela(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (raw !== null && typeof raw !== "string") throw new AiError("The path of Vela must be text");
  const file = (raw ?? "").trim().replace(/^"(.*)"$/, "$1").replace(/\\/g, "/");
  if (file && (/["'`#\r\n]/.test(file) || !isVela(file))) throw new AiError("There is no Vela at that path. Enter the whole path of vela.exe, the file next to vela-app.exe");
  return file;
}

export function findVela(picked = "", home = homedir()): string {
  if (picked) return isVela(picked) ? picked : "";
  try {
    const saved = JSON.parse(readFileSync(path.join(home, ".claude.json"), "utf-8")) as { mcpServers?: { vela?: { command?: unknown } } };
    const command = saved.mcpServers?.vela?.command;
    return typeof command === "string" && isVela(command) ? command : "";
  } catch {
    return "";
  }
}

let held: Socket | null = null;

function hold(home = process.env.VELA_HOME ?? path.join(process.env.LOCALAPPDATA ?? "", "vela")) {
  try {
    const { port, token } = JSON.parse(readFileSync(path.join(home, "hub.json"), "utf-8")) as { port: number; token: string };
    const socket = connect(port, "127.0.0.1", () => socket.write(`${token}\n`));
    const over = () => void (held === socket && (held = null));
    socket.on("error", over).on("close", over).resume().unref();
    held = socket;
  } catch {
    held = null;
  }
}

export async function startVela(vela: string): Promise<string> {
  if (!vela) return NO_VELA;
  if (held) return "";
  const started = await new Promise<boolean>((done) => execFile(vela, ["status"], { windowsHide: true, timeout: START_TIMEOUT }, (err) => done(!err)));
  if (!started) return NO_START;
  if (!held) hold();
  return "";
}
