import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
import { AlertTriangle, FolderOpen, RotateCw } from "lucide-react";
import { usePickVault, vaultErrorCode } from "@/hooks/useVault";
import { isDesktop } from "@/lib/native/platform";

const DESKTOP_HINTS: Record<string, { title: string; hint: string }> = {
  not_configured: {
    title: "Choose your vault",
    hint: "Pick the folder that holds your Obsidian vault. Luna only reads and writes notes inside it.",
  },
  missing: {
    title: "Vault folder not found",
    hint: "It may have been moved or renamed, or it lives on a drive that is not connected. Reconnect it and retry, or choose another folder.",
  },
  permission_denied: {
    title: "Vault folder is not readable",
    hint: "Luna does not have permission to read this folder. Check its permissions, or choose another folder.",
  },
};

/** Why the vault cannot be listed, and on desktop, the way out. */
export function VaultUnavailable({ error }: { error: Error }) {
  const queryClient = useQueryClient();
  const pickVault = usePickVault();
  const desktop = isDesktop();
  const code = vaultErrorCode(error);
  const copy = desktop ? DESKTOP_HINTS[code ?? ""] : undefined;
  // First run on desktop is setup, not a failure.
  const setup = desktop && code === "not_configured";

  const choose = () =>
    pickVault.mutate(undefined, {
      onSuccess: (status) => {
        if (status) toast.success("Vault connected", { description: status.path ?? undefined });
      },
      onError: (err) => toast.error("Could not use that folder", { description: err.message }),
    });

  return (
    <div className="glass-card p-6">
      <div className="flex items-start gap-3">
        {setup ? (
          <FolderOpen className="w-5 h-5 text-primary shrink-0 mt-0.5" />
        ) : (
          <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
        )}
        <div className="min-w-0">
          <p
            className={`text-sm font-medium ${setup ? "" : "text-destructive"}`}
          >
            {copy?.title ?? "Vault unavailable"}
          </p>
          <p className="text-xs text-muted-foreground mt-1 break-words">
            {copy ? copy.hint : error.message}
          </p>
          {copy && !setup && (
            <p className="text-xs text-muted-foreground mt-1 break-all">{error.message}</p>
          )}

          {desktop ? (
            <div className="flex items-center gap-2 mt-4">
              <Button size="sm" onClick={choose} disabled={pickVault.isPending}>
                <FolderOpen />
                Choose vault folder
              </Button>
              {!setup && (
                <Button size="sm" variant="outline" onClick={() => queryClient.invalidateQueries({ queryKey: ["vault"] })}>
                  <RotateCw />
                  Retry
                </Button>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground mt-2">
              Set <code>OBSIDIAN_VAULT_PATH</code> in <code>.env.local</code> and restart
              the dev server.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
