import { AiModelInput, AiProviderSelect } from "@/components/AiAreaFields";
import { Row } from "@/components/views/settings/rows";
import { ThemedSelect } from "@/components/ui/field-controls";
import { AI_EFFORTS, type AiEffort } from "@/lib/ai/ai";
import { AI_TASKS, claudeFor, taskAi, taskChoices, useTaskAi, useTaskChoices, type AiTask, type AnyAiTask } from "@/lib/settings/taskAi";

const MODELS = [
  { value: "", label: "Claude's default" },
  { value: "haiku", label: "Haiku" },
  { value: "sonnet", label: "Sonnet" },
  { value: "opus", label: "Opus" },
  { value: "fable", label: "Fable" },
];
const EFFORT_NAMES: Record<AiEffort, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

function Effort({ task }: { task: AiTask }) {
  const own = useTaskChoices()[task.id]?.effort;
  const usual = claudeFor(task.id).effort as AiEffort | "";
  const code = !task.any || taskAi(task.id as AnyAiTask)?.provider === "claude";
  return (
    <ThemedSelect
      aria-label={`Effort for ${task.label}`}
      className="w-36"
      value={own ?? ""}
      options={[{ value: "", label: !own && code && usual ? `${EFFORT_NAMES[usual]} effort` : "Default effort" }, ...AI_EFFORTS.map((e) => ({ value: e, label: `${EFFORT_NAMES[e]} effort` }))]}
      onChange={(effort) => taskChoices.set(task.id, { effort: (effort || undefined) as AiEffort | undefined })}
    />
  );
}

function AnyAi({ task }: { task: AiTask }) {
  const id = task.id as AnyAiTask;
  const ai = useTaskAi(id);
  const own = useTaskChoices()[id];
  return (
    <>
      <AiProviderSelect label={`AI for ${task.label}`} withNone={!ai} value={ai?.provider ?? "none"} onChange={(provider) => provider !== "none" && taskChoices.set(id, { provider, model: "" })} />
      <AiModelInput label={`Model for ${task.label}`} provider={ai?.provider} value={own?.model ?? ""} onCommit={(model) => taskChoices.set(id, { model })} />
    </>
  );
}

function ClaudeModel({ task }: { task: AiTask }) {
  useTaskAi("signal-chat");
  const { model } = claudeFor(task.id);
  const known = MODELS.some((m) => m.value === model);
  return <ThemedSelect aria-label={`Model for ${task.label}`} className="w-40" value={model} options={known ? MODELS : [...MODELS, { value: model, label: model }]} onChange={(next) => taskChoices.set(task.id, { model: next })} />;
}

export const TaskAis = ({ area }: { area: AiTask["area"] }) =>
  AI_TASKS.filter((t) => t.area === area).map((task) => (
    <Row key={task.id} title={`AI: ${task.label}`} description={[!task.any && "Runs on Claude Code.", "hint" in task && task.hint].filter(Boolean).join(" ")}>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {task.any ? <AnyAi task={task} /> : <ClaudeModel task={task} />}
        {!("helper" in task) && <Effort task={task} />}
      </div>
    </Row>
  ));
