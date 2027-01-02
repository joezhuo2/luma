import { toast } from "@/lib/app/toast";
import { FolderSearch } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { usePickVault, useVaultStatus } from "@/hooks/useVault";
import { Row } from "@/components/views/settings/rows";

export function VaultFolderSettings() {
  const vaultStatus = useVaultStatus();
  const pickVault = usePickVault();
  const chooseVault = () =>
    pickVault.mutate(undefined, {
      onSuccess: (status) => {
        if (status) toast.success("Vault connected", { description: status.path ?? undefined });
      },
      onError: (err) => toast.error("Could not use that folder", { description: err.message }),
    });
  const vaultPath = vaultStatus.data?.path ?? null;
  const vaultError = vaultStatus.data?.error;
  return (
    <>
      <Row
        title="Obsidian vault folder"
        description={vaultError && vaultPath ? `Unavailable: ${vaultPath}` : vaultPath ?? "No folder chosen yet."}
      >
        {vaultPath ? (
          <IconButton icon={FolderSearch} label="Change folder" spinning={pickVault.isPending} onClick={chooseVault} />
        ) : (
          <Button size="sm" disabled={pickVault.isPending} onClick={chooseVault}>
            <FolderSearch aria-hidden="true" /> Choose folder
          </Button>
        )}
      </Row>
    </>
  );
}
