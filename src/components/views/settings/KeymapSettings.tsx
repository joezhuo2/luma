import { useContext, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Row, SearchContext } from "@/components/views/settings/rows";
import { KEYMAP, KEYMAP_CATEGORY_LABELS, bindingFor, bindingFromEvent, formatBinding, hasModifier, moveBinding, setBinding, useKeymapOverrides, type KeymapAction, type KeymapCategory } from "@/lib/keymap";
import { findConflict } from "@/lib/keymapConflicts";
import { SEARCH_ACTION_ID } from "@/lib/keymaps/general";
import { isDesktop } from "@/lib/platform";

interface Pending {
  id: string;
  binding: string;
  clash?: KeymapAction;
}

export function KeymapSettings() {
  const overrides = useKeymapOverrides();
  const [recording, setRecording] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const { query, active } = useContext(SearchContext);
  const only = !query && active.startsWith("keymap#") ? active.split("#")[1] : null;
  const keymap = isDesktop() ? KEYMAP.filter((a) => a.id !== SEARCH_ACTION_ID) : KEYMAP;

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === "Escape") return setRecording(null);
      const binding = bindingFromEvent(e);
      if (!binding) return;
      const action = KEYMAP.find((a) => a.id === recording)!;
      const clash = findConflict(isDesktop() ? KEYMAP.filter((a) => a.id !== SEARCH_ACTION_ID) : KEYMAP, action, binding, bindingFor);
      setRecording(null);
      if (clash || (action.needsModifier && !hasModifier(binding))) return setPending({ id: recording, binding, clash });
      setBinding(recording, binding);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recording]);

  const record = (id: string) => {
    setPending(null);
    setRecording(recording === id ? null : id);
  };

  const groups = (Object.keys(KEYMAP_CATEGORY_LABELS) as KeymapCategory[])
    .map((category) => ({ category, actions: keymap.filter((a) => a.category === category) }))
    .filter((g) => g.actions.length > 0 && (!only || g.category === only));

  return (
    <>
      {groups.map(({ category, actions }) => (
        <div key={category} data-settings-anchor={category} className="space-y-3 pt-3 first:pt-0 scroll-mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{KEYMAP_CATEGORY_LABELS[category]}</p>
          {actions.map((action) => {
            const binding = bindingFor(action.id) ?? action.defaultKey;
            const asked = pending?.id === action.id ? pending : null;
            const clash = findConflict(keymap, action, binding, bindingFor);
            const problem = asked
              ? asked.clash
                ? `${formatBinding(asked.binding)} is already used by “${asked.clash.title}” (${KEYMAP_CATEGORY_LABELS[asked.clash.category]}).`
                : `${formatBinding(asked.binding)} would block typing here. Hold Ctrl or Alt with it.`
              : clash
                ? `Also used by “${clash.title}”.`
                : "";
            return (
              <Row key={action.id} title={action.title} description={problem}>
                {asked?.clash && (!action.needsModifier || hasModifier(asked.binding)) && (
                  <Button
                    size="sm"
                    onClick={() => {
                      moveBinding(action.id, asked.clash!.id, asked.binding);
                      setPending(null);
                    }}
                  >
                    Use it here
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => record(action.id)}>
                  {recording === action.id ? "Press a key… (Esc to cancel)" : formatBinding(binding)}
                </Button>
                {asked && (
                  <Button variant="ghost" size="sm" onClick={() => setPending(null)}>
                    Cancel
                  </Button>
                )}
                {!asked && action.id in overrides && (
                  <Button variant="ghost" size="sm" onClick={() => setBinding(action.id, null)}>
                    Reset
                  </Button>
                )}
              </Row>
            );
          })}
        </div>
      ))}
      {!only && Object.keys(overrides).length > 0 && (
        <div className="pt-3">
          <Button variant="outline" size="sm" onClick={() => Object.keys(overrides).forEach((id) => setBinding(id, null))}>
            Reset all
          </Button>
        </div>
      )}
    </>
  );
}
