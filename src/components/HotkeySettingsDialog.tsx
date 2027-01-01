import KeyDialog from "@/components/KeyDialog";
import { DEFAULT_ACCELERATORS, HOTKEY_COPY, type HotkeyAction } from "@/lib/native/hotkey";
import type { HotkeyStatus } from "@/hooks/useGlobalHotkey";

interface HotkeySettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: HotkeyAction;
  status: HotkeyStatus | null;
  setAccelerator: (action: HotkeyAction, accelerator: string) => Promise<unknown>;
  pause: (paused: boolean) => Promise<void>;
}

/**
 * Records a new global hotkey. Every combo is released while the dialog is
 * open so pressing one here is captured instead of acting on the window, and
 * re-registered on close.
 */
export default function HotkeySettingsDialog({
  open,
  onOpenChange,
  action,
  status,
  setAccelerator,
  pause,
}: HotkeySettingsDialogProps) {
  return (
    <KeyDialog
      open={open}
      onOpenChange={onOpenChange}
      title={HOTKEY_COPY[action].title}
      description={HOTKEY_COPY[action].description}
      current={status?.accelerator ?? DEFAULT_ACCELERATORS[action]}
      fallback={DEFAULT_ACCELERATORS[action]}
      failed={Boolean(status?.error)}
      save={(accelerator) => setAccelerator(action, accelerator)}
      pause={pause}
    />
  );
}
