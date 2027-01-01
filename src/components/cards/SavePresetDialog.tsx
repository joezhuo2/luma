import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PRESET_NAME_MAX, presets, SUGGESTED_NAMES, usePresets } from "@/lib/cards/presets";

export function SavePresetDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const none = usePresets().presets.length === 0;
  const [name, setName] = useState("");
  const [withLook, setWithLook] = useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Save this layout as…</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!presets.saveAs(name, withLook)) return;
            setName("");
            setWithLook(false);
            onOpenChange(false);
          }}
        >
          <div className="space-y-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Preset name" maxLength={PRESET_NAME_MAX} autoComplete="off" />
            {none && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested names">
                {SUGGESTED_NAMES.map((s) => (
                  <Button key={s} type="button" variant="outline" size="sm" onClick={() => setName(s)}>
                    {s}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <label className="flex items-center justify-between gap-4 text-sm font-medium">
            Include colours, corners and spacing
            <Switch checked={withLook} onCheckedChange={setWithLook} aria-label="Include the look" />
          </label>
          <div className="flex justify-end">
            <Button type="submit" disabled={!name.trim()}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
