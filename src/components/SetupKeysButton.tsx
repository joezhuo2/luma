import { useEffect, useState } from "react";
import SetupKeysDialog from "@/components/SetupKeysDialog";
import { Button } from "@/components/ui/button";
import { getEnvStatus, type EnvStatus } from "@/lib/native/setup";

export function SetupKeysButton({ onSaved, label = "Enter Google keys" }: { onSaved: () => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<EnvStatus | null>(null);
  useEffect(() => {
    getEnvStatus().then(setStatus, () => {});
  }, []);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        {label}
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
