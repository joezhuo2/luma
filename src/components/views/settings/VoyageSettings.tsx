import { CommitInput } from "@/components/AiAreaFields";
import { Row } from "@/components/views/settings/rows";
import { TaskAis } from "@/components/views/settings/TaskAis";
import { VaultFolderInput } from "@/components/views/settings/VaultFolderInput";
import { useJobs } from "@/modules/jobs/useJobs";
import { skillChoice, useSkillChoice } from "@/modules/jobs/skill";

export function VoyageSettings() {
  const skill = useSkillChoice();
  const { folder } = useJobs();
  return (
    <>
      <Row title="Job folder" description="The ai-job-application folder on this computer. The Voyage runs its commands and shows its tracker. Blank uses ai-job-application in your Documents.">
        <CommitInput value={skill.dir} onCommit={(dir) => skillChoice.set({ dir: dir.replace(/^"|"$/g, "") })} label="Job folder" placeholder="Documents\ai-job-application" />
      </Row>
      <Row title="Job notes folder" description="The vault folder with your job notes and The Voyage's chats.">
        <VaultFolderInput label="Job notes folder" value={skill.notes} usual={folder} onSave={(notes) => skillChoice.set({ notes })} />
      </Row>
      <Row title="Job data folder" description="The vault folder with your tracker, profile, preferences, companies and resumes. Blank uses the one your job folder names in me.path, then career/jobs/me, then me in the job folder.">
        <VaultFolderInput label="Job data folder" value={skill.data} usual="career/jobs/me" onSave={(data) => skillChoice.set({ data })} />
      </Row>
      <TaskAis area="voyage" />
    </>
  );
}
