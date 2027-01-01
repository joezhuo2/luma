import { useEffect } from "react";
import { bindingFor, bindingFromEvent, presetKeyId, shortcutBlocked } from "@/lib/settings/keymap";
import { NEXT_PRESET_ACTION_ID } from "@/lib/keymaps/general";
import { presets } from "@/lib/cards/presets";
import { cardDragging, startPresetSchedule } from "@/lib/cards/presetSchedule";

export function useLayoutPresets() {
  useEffect(() => {
    presets.offerUnsaved();
    return startPresetSchedule();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || shortcutBlocked(e) || cardDragging()) return;
      const binding = bindingFromEvent(e);
      if (!binding) return;
      const preset = presets.getState().presets.find((p) => bindingFor(presetKeyId(p.id)) === binding);
      if (!preset && bindingFor(NEXT_PRESET_ACTION_ID) !== binding) return;
      e.preventDefault();
      if (preset) presets.switchTo(preset.id);
      else presets.next();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
