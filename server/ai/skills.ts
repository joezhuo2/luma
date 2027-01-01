import { execFile } from "node:child_process";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { claudeEnv, findClaude, NOT_INSTALLED } from "./claudeCode";
import { AiError } from "./errors";

const MARKET = "joezhuo2";
const REPO = "joezhuo2/skills";
const SKILLS = ["linkedin-post-writer", "video-machine"] as const;
type SkillName = (typeof SKILLS)[number];
const TIMEOUT = 3 * 60_000;

export interface AgentSkill {
  name: SkillName;
  version: string | null;
  own: boolean;
}

export type RunPlugin = (args: string[]) => Promise<string>;

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude");
const ownCopy = (home: string, name: SkillName) => path.join(home, "skills", name);

const runPlugin: RunPlugin = (args) => {
  const bin = findClaude();
  if (!bin) throw new AiError(NOT_INSTALLED);
  return new Promise((resolve, reject) => {
    execFile(bin, ["plugin", ...args], { env: claudeEnv() as NodeJS.ProcessEnv, windowsHide: true, timeout: TIMEOUT, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      reject(new AiError(messageOf(stdout) || stderr.trim().slice(0, 300) || "Claude Code could not update the skills. Check your connection and try again."));
    }).stdin?.end();
  });
};

function messageOf(stdout: string): string {
  try {
    const { message } = JSON.parse(stdout.trim().split("\n").pop() ?? "") as { message?: unknown };
    return typeof message === "string" ? message.slice(0, 300) : "";
  } catch {
    return "";
  }
}

export async function listSkills(run: RunPlugin = runPlugin, home = claudeHome()): Promise<AgentSkill[]> {
  const installed = JSON.parse(await run(["list", "--json"])) as { id?: string; version?: string; scope?: string }[];
  return SKILLS.map((name) => ({
    name,
    version: installed.find((p) => p.id === `${name}@${MARKET}` && p.scope === "user")?.version ?? null,
    own: existsSync(path.join(ownCopy(home, name), "SKILL.md")),
  }));
}

async function update(replace: SkillName | null, run: RunPlugin, home: string): Promise<AgentSkill[]> {
  const before = await listSkills(run, home);
  await run(["marketplace", "update", MARKET, "--json"]).catch(() => run(["marketplace", "add", REPO]));
  for (const { name, version, own } of before) {
    if (own && name !== replace) continue;
    await run([version ? "update" : "install", `${name}@${MARKET}`, "--scope", "user", "--json"]);
    if (!own) continue;
    const kept = path.join(home, "skills-replaced");
    mkdirSync(kept, { recursive: true });
    renameSync(ownCopy(home, name), path.join(kept, `${name}-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`));
  }
  return listSkills(run, home);
}

let working: Promise<AgentSkill[]> | null = null;

export function updateSkills(body: unknown, run: RunPlugin = runPlugin, home = claudeHome()): Promise<AgentSkill[]> {
  const { replace = null } = (body ?? {}) as { replace?: unknown };
  if (replace !== null && !SKILLS.includes(replace as SkillName)) throw new AiError("That skill is not known", 400);
  if (working) throw new AiError("The skills are being updated already", 409);
  working = update(replace as SkillName | null, run, home).finally(() => (working = null));
  return working;
}
