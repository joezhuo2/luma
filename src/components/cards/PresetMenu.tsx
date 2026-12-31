import { useEffect, useState } from "react";
import { LayoutTemplate, Plus, Save, Settings2, Undo2 } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { GLASS_ICON_BUTTON, IconButton } from "@/components/ui/icon-button";
import { bindingFor, keyLabel, presetKeyId } from "@/lib/keymap";
import { MAX_PRESETS, presets, usePresetChanged, usePresets } from "@/lib/presets";
import { cardLists } from "@/lib/presetCompare";
import type { CardDef } from "./card";
import { SavePresetDialog } from "./SavePresetDialog";

const ITEM = "gap-2";
const ICON = "h-4 w-4 shrink-0";

function MenuItems({ changed, onSave, onManage }: { changed: boolean; onSave: () => void; onManage?: () => void }) {
  const { presets: list, active } = usePresets();
  const current = list.find((p) => p.id === active);
  const full = list.length >= MAX_PRESETS;

  return (
    <>
      {list.length > 0 && (
        <>
          <div className="max-h-64 overflow-y-auto scrollbar-thin">
            {list.map((p) => (
              <DropdownMenuCheckboxItem key={p.id} checked={p.id === active} onSelect={() => presets.switchTo(p.id)} className={ITEM}>
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {bindingFor(presetKeyId(p.id)) && <span className="shrink-0 text-xs text-muted-foreground">{keyLabel(presetKeyId(p.id))}</span>}
              </DropdownMenuCheckboxItem>
            ))}
          </div>
          <DropdownMenuSeparator />
        </>
      )}
      {current && changed && (
        <>
          <DropdownMenuLabel className="text-xs font-medium [overflow-wrap:anywhere]">Your layout differs from the saved “{current.name}”</DropdownMenuLabel>
          <DropdownMenuItem className={ITEM} onSelect={() => presets.update(current.id)}>
            <Save className={ICON} />
            Update
          </DropdownMenuItem>
          <DropdownMenuItem className={ITEM} onSelect={() => presets.switchTo(current.id)}>
            <Undo2 className={ICON} />
            Go back
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem className={ITEM} disabled={full} onSelect={onSave}>
        <Plus className={ICON} />
        {full ? `${MAX_PRESETS} presets at most` : "Save this layout as…"}
      </DropdownMenuItem>
      {onManage && list.length > 0 && (
        <DropdownMenuItem className={ITEM} onSelect={onManage}>
          <Settings2 className={ICON} />
          Manage presets
        </DropdownMenuItem>
      )}
    </>
  );
}

export function PresetMenu({ cards, onManage }: { cards?: readonly CardDef[]; onManage?: () => void }) {
  const { presets: list, active } = usePresets();
  const changed = usePresetChanged();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (cards) cardLists.know("home", cards);
  }, [cards]);

  useEffect(() => {
    if (changed) presets.learn();
  }, [changed, active]);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton icon={LayoutTemplate} label="Layout presets" hint={list.find((p) => p.id === active)?.name} className={GLASS_ICON_BUTTON} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64" onCloseAutoFocus={(e) => saving && e.preventDefault()}>
          <MenuItems changed={changed} onSave={() => setSaving(true)} onManage={onManage} />
        </DropdownMenuContent>
      </DropdownMenu>
      <SavePresetDialog open={saving} onOpenChange={setSaving} />
    </>
  );
}
