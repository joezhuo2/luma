import { useRef, useState } from "react";
import { toast } from "@/lib/app/toast";
import { Download, Undo2, Upload } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Row } from "@/components/views/settings/rows";
import { downloadText } from "@/lib/trades/acbReport";
import { MAX_FILE_BYTES, applyImport, canUndoImport, exportSettings, leftOut, planImport, undoImport, type ImportPlan, type SettingChange } from "@/lib/settings/settingsFile";
import { toLocalDateStr } from "@/lib/utils";
import { errorText } from "@/lib/values";

const KIND_LABELS: Record<SettingChange["kind"], string> = { added: "New", changed: "Changed", removed: "Back to default" };

const failed = (title: string, err: unknown) => toast.error(title, { description: errorText(err) });

export function DataSettings({ reload = () => window.location.reload() }: { reload?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [undoable] = useState(() => canUndoImport());

  const save = () => {
    try {
      const name = `luna-settings-${toLocalDateStr()}.json`;
      downloadText(name, exportSettings(), "application/json");
      const secret = leftOut();
      toast.success("Settings exported", {
        description: `Look for ${name} in your downloads.${secret.length > 0 ? ` Left out, because a password or key is in it: ${secret.join(", ")}.` : ""}`,
      });
    } catch (err) {
      failed("Could not export the settings", err);
    }
  };

  const read = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error("This file is too large to be a Luna settings file.");
      const next = planImport(await file.text());
      if (next.changes.length === 0) toast("Nothing to import", { description: "Your settings already match this file." });
      else setPlan(next);
    } catch (err) {
      failed("Could not import that file", err);
    }
  };

  const run = (title: string, change: () => void) => {
    try {
      change();
      reload();
    } catch (err) {
      failed(title, err);
    }
  };

  return (
    <>
      <Row title="Export settings" description="Saves settings and layouts from Luna's pages to one file, without API keys, sign-ins, mail or chats. The taskbar, Luna Files, the converter, global hotkeys and your own background images are not in it.">
        <IconButton icon={Download} label="Export" onClick={save} />
      </Row>
      <Row title="Import settings" description="Shows what will change first.">
        {undoable && (
          <IconButton icon={Undo2} label="Undo last import" variant="ghost" onClick={() => run("Could not undo the import", undoImport)} />
        )}
        <IconButton icon={Upload} label="Import" onClick={() => input.current?.click()} />
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-label="Settings file"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </Row>
      <AlertDialog open={plan !== null} onOpenChange={(open) => !open && setPlan(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import {plan?.changes.length} {plan?.changes.length === 1 ? "change" : "changes"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Luna reloads afterwards. You can undo it here.
              {plan && plan.skipped > 0 && ` ${plan.skipped} ${plan.skipped === 1 ? "entry" : "entries"} will be left out: not a setting, or one that holds a password or key.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-64 space-y-2 overflow-y-auto scrollbar-thin pr-2 text-sm" aria-label="Changes">
            {plan?.changes.map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-4">
                <span className="min-w-0 truncate" title={c.name}>{c.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{KIND_LABELS[c.kind]}</span>
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => plan && run("Could not import the settings", () => applyImport(plan))}>Import</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
