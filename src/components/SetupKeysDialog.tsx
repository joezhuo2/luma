import { useState } from "react";
import { KeyRound } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { openExternal } from "@/lib/native/platform";
import { SETUP_KEYS, writeEnv, type EnvStatus, type SetupKey } from "@/lib/native/setup";
import { errorText } from "@/lib/values";

const REDIRECT = "http://localhost/api/mail/auth/callback";

function MicrosoftSteps() {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">Where to get it</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-4">
        <li>
          Sign in at{" "}
          <button type="button" className="text-primary hover:underline" onClick={() => void openExternal("https://entra.microsoft.com").catch(() => toast.error("Could not open entra.microsoft.com"))}>
            entra.microsoft.com
          </button>
          , open App registrations and choose New registration.
        </li>
        <li>For accounts, pick Any Entra ID Tenant + Personal Microsoft accounts.</li>
        <li>
          For the redirect URI, pick Public client/native and enter <code className="select-all break-all">{REDIRECT}</code>.
        </li>
        <li>Press Register and copy the Application (client) ID here. It needs no secret.</li>
      </ol>
    </details>
  );
}

interface Props {
  open: boolean;
  status: EnvStatus | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (status: EnvStatus) => void;
}

export default function SetupKeysDialog({ open, status, onOpenChange, onSaved }: Props) {
  const [values, setValues] = useState<Partial<Record<SetupKey, string>>>({});
  const [saving, setSaving] = useState(false);
  const filled = Object.values(values).some((v) => v?.trim());

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await writeEnv(values));
      setValues({});
      toast.success("Keys saved", { description: "The local API restarts with them on its next request." });
      onOpenChange(false);
    } catch (err) {
      toast.error("Could not save the keys", { description: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-primary" />
            Local API keys
          </DialogTitle>
          <DialogDescription>
            Saved to .env.local in the Luna settings folder on this device. A field left empty keeps its saved value; saved values are never shown.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (filled) void save();
          }}
        >
          {SETUP_KEYS.map(({ key, label, placeholder, secret }) => (
            <div key={key} className="space-y-1">
              <Label htmlFor={`setup-${key}`}>
                {label}
                {status?.[key] && <span className="ml-2 text-xs font-normal text-muted-foreground">saved</span>}
              </Label>
              <Input
                id={`setup-${key}`}
                type={secret ? "password" : "text"}
                autoComplete="off"
                spellCheck={false}
                placeholder={status?.[key] ? "Leave empty to keep" : placeholder}
                value={values[key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
              />
              {key === "MICROSOFT_CLIENT_ID" && <MicrosoftSteps />}
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!filled || saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
