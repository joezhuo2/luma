import { useContext, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FolderOpen, RotateCw, Sparkles } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { usePickVault, vaultErrorCode } from "@/hooks/useVault";
import { appUi } from "@/lib/app/appUi";
import { NO_ASSISTANT } from "@/lib/settings/assistantSettings";
import { isDesktop } from "@/lib/native/platform";
import { errorText } from "@/modules/observatory/errorText";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";

export function Field({ label, htmlFor, className = "", children }: { label: string; htmlFor?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 space-y-1.5 ${className}`}>
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="text-xs uppercase tracking-widest text-muted-foreground">
      {children}
    </h2>
  );
}

function SettingsHint({ what, section, link }: { what: string; section: string; link: string }) {
  const navigate = useContext(NoteNavigateContext);
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {what}
      <button
        type="button"
        onClick={() => {
          appUi.setSettingsSection(section);
          navigate?.("settings");
        }}
        className="rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        {link}
      </button>
    </p>
  );
}

export const AssistantHint = ({ what }: { what: string }) => <SettingsHint what={what} section="assistant" link={NO_ASSISTANT} />;
export const SkillHint = () => <SettingsHint what="The chat needs an ai-job-application folder." section="voyage" link="Pick it in Settings, The Voyage" />;

export function VaultProblem({ error, what }: { error: unknown; what: string }) {
  const client = useQueryClient();
  const pick = usePickVault();
  const setup = vaultErrorCode(error) === "not_configured";
  const choose = () =>
    pick.mutate(undefined, {
      onSuccess: (status) => status && toast.success("Vault connected", { description: status.path ?? undefined }),
      onError: (err) => toast.error("Could not use that folder", { description: err.message }),
    });
  return (
    <div role={setup ? undefined : "alert"} className="glass-card flex items-start gap-3 p-6">
      {setup ? <FolderOpen className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden /> : <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden />}
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold">{setup ? "Connect your vault" : "Could not read your vault"}</p>
        <p className="break-words text-xs text-muted-foreground">
          {setup ? (isDesktop() ? `${what} are plain notes in your Obsidian vault. Pick the folder that holds it.` : `${what} are plain notes in your Obsidian vault. Set OBSIDIAN_VAULT_PATH in .env.local and restart the server.`) : errorText(error)}
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          {isDesktop() && (
            <Button size="sm" onClick={choose} disabled={pick.isPending}>
              <FolderOpen /> Choose vault folder
            </Button>
          )}
          {!setup && (
            <Button size="sm" variant="outline" onClick={() => void client.invalidateQueries({ queryKey: ["vault"] })}>
              <RotateCw /> Try again
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
