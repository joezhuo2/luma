import { useContext, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { Row, SearchContext } from "@/components/views/settings/rows";
import { KEYMAP, KEYMAP_CATEGORY_LABELS, bindingFor, bindingFromEvent, formatBinding, bindingProblem, moveBinding, setBinding, useKeymapOverrides, type KeymapAction, type KeymapCategory } from "@/lib/settings/keymap";
import { findConflict, takenOutside, type GlobalKeys } from "@/lib/settings/keymapConflicts";
import { SEARCH_ACTION_ID } from "@/lib/keymaps/general";
import { isDesktop } from "@/lib/native/platform";

interface Pending {
  id: string;
  binding: string;
  clash?: KeymapAction;
  refused?: string;
}

export function KeymapSettings({ globals, pause }: { globals?: GlobalKeys | null; pause?: (paused: boolean) => Promise<void> }) {
  const overrides = useKeymapOverrides();
  const [recording, setRecording] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const { query, active } = useContext(SearchContext);
  const only = !query && active.startsWith("keymap#") ? active.split("#")[1] : null;
  const keymap = isDesktop() ? KEYMAP.filter((a) => a.id !== SEARCH_ACTION_ID) : KEYMAP;

  const isRecording = recording !== null;
  useEffect(() => {
    if (!isRecording || !pause) return;
    void pause(true);
    return () => void pause(false);
  }, [isRecording, pause]);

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
      const outside = takenOutside(binding, globals);
      const refused = bindingProblem(action, binding) ?? (outside && `${formatBinding(binding)} is already used by ${outside}.`);
      const clash = findConflict(isDesktop() ? KEYMAP.filter((a) => a.id !== SEARCH_ACTION_ID) : KEYMAP, action, binding, bindingFor);
      setRecording(null);
      if (clash || refused) return setPending({ id: recording, binding, clash, refused });
      setBinding(recording, binding);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recording, globals]);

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
            const outside = takenOutside(binding, globals);
            const problem = asked
              ? asked.refused ?? `${formatBinding(asked.binding)} is already used by “${asked.clash!.title}” (${KEYMAP_CATEGORY_LABELS[asked.clash!.category]}).`
              : clash
                ? `Also used by “${clash.title}”.`
                : outside
                  ? `Also used by ${outside}.`
                  : "";
            return (
              <Row key={action.id} title={action.title} description={problem}>
                {asked?.clash && !asked.refused && (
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
                  <IconButton icon={RotateCcw} label="Reset" variant="ghost" onClick={() => setBinding(action.id, null)} />
                )}
              </Row>
            );
          })}
        </div>
      ))}
      {!only && Object.keys(overrides).length > 0 && (
        <div className="pt-3">
          <Button variant="outline" size="sm" onClick={() => Object.keys(overrides).forEach((id) => setBinding(id, null))}>
            <RotateCcw /> Reset all
          </Button>
        </div>
      )}
    </>
  );
}
