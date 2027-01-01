import { Pencil } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { useGlobalHotkeys } from "@/hooks/useGlobalHotkey";
import { formatAccelerator, HOTKEY_COPY, type HotkeyAction } from "@/lib/native/hotkey";
import { searchShortcutLabel, useKeymapOverrides } from "@/lib/settings/keymap";
import { Row } from "@/components/views/settings/rows";

function Combo({ children, error }: { children: React.ReactNode; error?: boolean }) {
  return (
    <kbd
      className={`inline-flex items-center rounded-md border px-2 py-1 text-xs font-medium ${
        error ? "border-red-500/30 bg-red-500/10 text-red-400" : "border-white/10 bg-white/5 text-muted-foreground"
      }`}
    >
      {children}
    </kbd>
  );
}

function SearchCombo() {
  useKeymapOverrides();
  return <Combo>{searchShortcutLabel()}</Combo>;
}

export function ShortcutSettings({ hotkeys, desktop, onEdit }: { hotkeys: ReturnType<typeof useGlobalHotkeys>; desktop: boolean; onEdit: (action: HotkeyAction) => void }) {
  return (
    <>
      {(["toggle", "palette", "home", "dnd", "command", "convertSelection", "convertClipboard"] as const).map((action) => {
        const status = hotkeys.statuses?.[action];
        if (!status) return null;
        return (
          <Row key={action} title={HOTKEY_COPY[action].title} description={HOTKEY_COPY[action].description}>
            <Combo error={Boolean(status.error)}>
              {status.error ? "not registered" : status.accelerator ? formatAccelerator(status.accelerator) : "not set"}
            </Combo>
            <IconButton icon={Pencil} label="Change" onClick={() => onEdit(action)} />
          </Row>
        );
      })}
      {!desktop && (
        <Row title="Open search bar" description="Opens or closes the search bar over any page while Luna is focused. Change it under In-app shortcuts → General.">
          <SearchCombo />
        </Row>
      )}
    </>
  );
}
