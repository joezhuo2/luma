import { CheckedInput } from "./CheckedInput";
import { useVaultNotes } from "@/hooks/useVault";
import { cleanVaultFolder, vaultFolderProblem } from "@/lib/obsidian/noteFiles";
import { EVERY_NOTE } from "@/modules/jobs/useJobs";

export function VaultFolderInput({ label, value, usual, onSave }: { label: string; value: string; usual: string; onSave: (folder: string) => void }) {
  const notes = useVaultNotes(EVERY_NOTE).data?.notes;
  return (
    <div className="w-72 max-w-full">
      <CheckedInput label={label} value={value} placeholder={usual} clean={cleanVaultFolder} problem={(folder) => vaultFolderProblem(folder, notes?.map((n) => n.path))} onSave={onSave} />
    </div>
  );
}
