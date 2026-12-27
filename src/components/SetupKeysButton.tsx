import { useEffect, useState } from "react";
import SetupKeysDialog from "@/components/SetupKeysDialog";
import { Button } from "@/components/ui/button";
import { getEnvStatus, type EnvStatus } from "@/lib/setup";

export function SetupKeysButton({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<EnvStatus | null>(null);
  useEffect(() => {
    getEnvStatus().then(setStatus, () => {});
  }, []);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Enter Google keys
      </Button>
      <SetupKeysDialog
        open={open}
        status={status}
        onOpenChange={setOpen}
        onSaved={(next) => {
          setStatus(next);
          onSaved();
        }}
      />
    </>
  );
}
