import { CommitInput } from "@/components/AiAreaFields";
import { Row } from "@/components/views/settings/rows";
import { ThemedSelect } from "@/components/ui/field-controls";
import { SKILL_MODELS, skillChoice, useSkillChoice } from "@/modules/jobs/skill";

export function VoyageSettings() {
  const skill = useSkillChoice();
  return (
    <>
      <Row title="Job folder" description="The ai-job-application folder on this computer. The Voyage runs its commands and shows its tracker. Blank uses ai-job-application in your Documents.">
        <CommitInput value={skill.dir} onCommit={(dir) => skillChoice.set({ dir: dir.replace(/^"|"$/g, "") })} label="Job folder" placeholder="Documents\ai-job-application" />
      </Row>
      <Row title="Claude model" description="Writes the answers in The Voyage's chat on your Claude plan. Emails move applications by rules, without a model.">
        <ThemedSelect aria-label="Claude model for The Voyage" className="w-40" value={skill.model} options={SKILL_MODELS} onChange={(model) => skillChoice.set({ model })} />
      </Row>
    </>
  );
}
