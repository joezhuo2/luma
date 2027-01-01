import { fetchRawNote } from "@/hooks/useVault";
import { askAi } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { parseRules, rulesInput, type RuleSource } from "./postsAi";
import { bulletLines, hideKeys, newRules } from "./rules";

export interface ClaudeProject {
  name: string;
  folders: string[];
  sessions: number;
  updated: number;
}

interface ClaudeTalk {
  text: string;
  messages: number;
  cut: boolean;
}

export interface RuleFile {
  name: string;
  text: string;
}

export interface FoundRules {
  rules: string[];
  cut: boolean;
}

const MAX_NOTE = 20_000;
const MAX_TOTAL = 240_000;

export async function claudeProjects(): Promise<ClaudeProject[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<ClaudeProject[]>("claude_projects");
}

async function claudeTalk(folders: string[]): Promise<ClaudeTalk> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<ClaudeTalk>("claude_talk", { folders });
}

/** Keeps the first sources whole and cuts what no longer fits. */
export function fitSources(sources: RuleSource[]): { sources: RuleSource[]; cut: boolean } {
  let left = MAX_TOTAL;
  let cut = false;
  const kept: RuleSource[] = [];
  for (const { name, text, max } of sources) {
    const room = Math.min(max, left);
    if (text.length > room) cut = true;
    if (room > 0 && text.trim()) kept.push({ name, text: text.slice(0, room), max });
    left -= Math.min(text.length, room);
  }
  return { sources: kept, cut };
}

export async function findRules({ ai, notes, files, pasted, folders, known }: { ai: AssistantAi | null; notes: string[]; files: RuleFile[]; pasted: string; folders: string[]; known: string[] }): Promise<FoundRules> {
  const texts = await Promise.all(notes.map(async (path) => ({ name: path, text: (await fetchRawNote(path)).content, max: MAX_NOTE })));
  const written: RuleSource[] = [{ name: "Pasted by the user", text: pasted, max: MAX_NOTE * 2 }, ...texts, ...files.map((f) => ({ ...f, max: MAX_NOTE }))];
  if (!ai) return { rules: newRules(written.flatMap((s) => bulletLines(s.text)), known), cut: false };
  const talk = folders.length ? await claudeTalk(folders) : null;
  if (talk?.text) written.push({ name: "Chats with Claude, newest session first", text: talk.text, max: MAX_TOTAL });
  const { sources, cut } = fitSources(written.map((s) => ({ ...s, text: hideKeys(s.text) })));
  if (!sources.length) return { rules: [], cut: false };
  return { rules: newRules(parseRules(await askAi(rulesInput(ai, { sources, rules: known }))), known), cut: cut || !!talk?.cut };
}
