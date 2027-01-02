import type { ClaudeRunEvent } from "@/lib/ai/ai";
import { isObject, plural } from "@/lib/values";

const KINDS = ["thought", "said", "tool", "change"] as const;

export interface AgentStep {
  kind: (typeof KINDS)[number];
  text: string;
  name?: string;
  sub?: true;
  failed?: true;
}

const MAX_TEXT = 4000;
const MAX_KEPT = 300;
const MAX_CHARS = 60_000;

/** Collects what Claude thinks and does between the question and its answer. */
export function recordSteps() {
  let steps: AgentStep[] = [];
  const calls = new Map<string, number>();
  const add = (step: AgentStep) => void (steps = [...steps, { ...step, text: step.text.slice(0, MAX_TEXT) }]);
  return {
    all: () => steps,
    /** `said` is what it wrote before this event. Returns false for events that are no step. */
    hear(e: ClaudeRunEvent, said: string): boolean {
      if (e.type === "thought") add({ kind: "thought", text: e.text });
      else if (e.type === "tool") {
        if (said.trim()) add({ kind: "said", text: said.trim() });
        calls.set(e.id, steps.length);
        add({ kind: e.name === "Write" || e.name === "Edit" ? "change" : "tool", name: e.name, text: e.text, ...(e.sub && { sub: true }) });
      } else if (e.type === "failed") {
        const at = calls.get(e.id);
        if (at !== undefined) steps = steps.map((s, i) => (i === at ? { ...s, failed: true } : s));
      } else return false;
      return true;
    },
    /** What is saved with the answer: the newest steps, up to a size a note can hold. */
    kept(): { steps?: AgentStep[] } {
      let [room, from] = [MAX_CHARS, steps.length];
      while (from > 0 && steps.length - from < MAX_KEPT && (room -= steps[from - 1]!.text.length) >= 0) from--;
      return from < steps.length ? { steps: steps.slice(from) } : {};
    },
  };
}

export const cleanSteps = (v: unknown): AgentStep[] =>
  Array.isArray(v)
    ? v.flatMap((s) =>
        isObject(s) && KINDS.includes(s.kind as AgentStep["kind"]) && typeof s.text === "string"
          ? [{ kind: s.kind as AgentStep["kind"], text: s.text, ...(typeof s.name === "string" && { name: s.name }), ...(s.sub === true && { sub: true as const }), ...(s.failed === true && { failed: true as const }) }]
          : [],
      )
    : [];

const NAMES = { thought: "thought", said: "note", tool: "tool call", change: "file change" };

export const stepsLabel = (steps: AgentStep[]) =>
  KINDS.flatMap((kind) => {
    const count = steps.filter((s) => s.kind === kind).length;
    return count ? [plural(count, NAMES[kind])] : [];
  }).join(", ");
