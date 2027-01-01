import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import SetupKeysDialog from "@/components/SetupKeysDialog";
import { type EnvStatus, getEnvStatus, SETUP_KEYS } from "@/lib/native/setup";
import { Row } from "@/components/views/settings/rows";

function SetupKeysRow() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<EnvStatus | null>(null);
  useEffect(() => {
    getEnvStatus().then(setStatus, () => {});
  }, []);
  const missing = status ? SETUP_KEYS.filter(({ key }) => !status[key]).map(({ label }) => label) : [];
  return (
    <Row
      title="Local API keys"
      description={
        !status
          ? "Google keys for the calendar and mail, Plaid keys for bank sync."
          : missing.length
            ? `Missing: ${missing.join(", ")}. The calendar and mail need the Google keys; bank sync needs the Plaid keys.`
            : "Google and Plaid keys are saved on this device."
      }
    >
      <IconButton icon={KeyRound} label="Enter keys" onClick={() => setOpen(true)} />
      <SetupKeysDialog open={open} status={status} onOpenChange={setOpen} onSaved={setStatus} />
    </Row>
  );
}

export function StartupSettings({ launchAtLogin, setLaunchAtLogin }: { launchAtLogin: boolean; setLaunchAtLogin: (on: boolean) => void }) {
  return (
    <>
      <Row
        title="Launch at login"
        description="Starts hidden in the tray so the hotkeys work right after you sign in. Closing the window keeps Luna in the tray; use Quit in the tray to exit."
      >
        <Switch checked={launchAtLogin} onCheckedChange={setLaunchAtLogin} />
      </Row>
      <SetupKeysRow />
    </>
  );
}
