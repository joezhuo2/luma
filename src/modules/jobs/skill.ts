import { useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { streamEvents, type ClaudeRunEvent } from "@/lib/ai/ai";
import { ApiError, apiRequest } from "@/lib/data/apiRequest";
import { patchRows, type RowPatch } from "./tracker";
import { readStored, writeStored } from "@/lib/data/stored";

export const SKILL_MODELS = [
  { value: "", label: "Claude's default" },
  { value: "haiku", label: "Haiku" },
  { value: "sonnet", label: "Sonnet" },
  { value: "opus", label: "Opus" },
  { value: "fable", label: "Fable" },
];

export interface SkillChoice {
  dir: string;
  model: string;
}

const KEY = "luna-jobs-skill";
const NONE: SkillChoice = { dir: "", model: "" };
const listeners = new Set<() => void>();
let choice: SkillChoice | null = null;

export const skillChoice = {
  get: () => (choice ??= { ...NONE, ...readStored<Partial<SkillChoice>>(KEY, NONE) }),
  set(patch: Partial<SkillChoice>) {
    choice = { ...skillChoice.get(), ...patch };
    writeStored(KEY, choice);
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  _reset: () => (choice = null),
};
export const useSkillChoice = () => useSyncExternalStore(skillChoice.subscribe, skillChoice.get);

export interface SkillFiles {
  dir: string;
  tracker: string;
  preferences: string;
  companies: string;
  profile: string;
  resume: boolean;
}

const post = <T>(route: string, body: unknown) => apiRequest<T>(`/api/ai/skill/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, "Job folder error");

export const readSkill = (dir = skillChoice.get().dir) => post<SkillFiles>("read", { dir });
export const writeSkill = (dir: string, file: "tracker" | "preferences" | "companies", before: string, text: string) => post<{ ok: true }>("write", { dir, file, before, text });
export const sendResume = (dir: string, name: string, data: string) => post<{ path: string; ready: boolean }>("resume", { dir, name, data });

export interface SkillRunInput {
  dir: string;
  text: string;
  session: string;
  resume: boolean;
  model: string;
  vault: string;
  images?: string[];
  once?: boolean;
}
export const streamSkill = (input: SkillRunInput, onEvent: (e: ClaudeRunEvent) => void, signal?: AbortSignal, chat?: string) => streamEvents("/api/ai/skill/run", input, onEvent, signal, chat);

const SKILL = ["job-skill"];

export function useSkill() {
  const { dir } = useSkillChoice();
  const client = useQueryClient();
  const query = useQuery({ queryKey: [...SKILL, dir], queryFn: () => readSkill(dir), retry: false, refetchOnWindowFocus: true });
  const missing = query.error instanceof ApiError && query.error.status === 404;
  return {
    files: query.data ?? null,
    loading: query.isLoading,
    missing,
    error: query.data || missing ? null : query.error,
    refresh: () => client.invalidateQueries({ queryKey: SKILL }),
  };
}

/** Changes rows of the tracker, reading it again when it changed in between. `patches` gets the text as it is now. */
export async function changeTracker(dir: string, patches: (text: string) => ReadonlyMap<number, RowPatch>): Promise<{ before: string; after: string }> {
  for (let attempt = 0; ; attempt++) {
    const { tracker: before } = await readSkill(dir);
    const after = patchRows(before, patches(before));
    if (after === before) return { before, after };
    try {
      await writeSkill(dir, "tracker", before, after);
      return { before, after };
    } catch (err) {
      if (attempt > 1 || !(err instanceof ApiError) || err.status !== 409) throw err;
    }
  }
}
