import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Trash2 } from "lucide-react";
import { SavePresetDialog } from "@/components/cards/SavePresetDialog";
import { Button } from "@/components/ui/button";
import { TimeField } from "@/components/ui/field-controls";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { appUi } from "@/lib/app/appUi";
import { keyLabel, presetKeyId, useKeymapOverrides } from "@/lib/settings/keymap";
import { DEFAULT_SCHEDULE, MAX_PRESETS, PRESET_NAME_MAX, presets, usePresets, type Preset } from "@/lib/cards/presets";
import { cn } from "@/lib/utils";

const DAYS = [
  { day: 1, short: "Mo", name: "Monday" },
  { day: 2, short: "Tu", name: "Tuesday" },
  { day: 3, short: "We", name: "Wednesday" },
  { day: 4, short: "Th", name: "Thursday" },
  { day: 5, short: "Fr", name: "Friday" },
  { day: 6, short: "Sa", name: "Saturday" },
  { day: 0, short: "Su", name: "Sunday" },
];

function NameField({ preset }: { preset: Preset }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      value={draft ?? preset.name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) presets.rename(preset.id, draft);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key !== "Escape") return;
        e.stopPropagation();
        setDraft(null);
      }}
      aria-label={`Name of ${preset.name}`}
      maxLength={PRESET_NAME_MAX}
      autoComplete="off"
      className="h-8 min-w-40 flex-1"
    />
  );
}

function Schedule({ preset }: { preset: Preset }) {
  const { on, days, from, to } = preset.schedule ?? DEFAULT_SCHEDULE;
  const set = (patch: Parameters<typeof presets.setSchedule>[1]) => presets.setSchedule(preset.id, patch);
  return (
    <>
      <Row title="Switch by time" description={!on ? "" : !days.length ? "Pick at least one day." : to <= from ? "Ends the next day." : ""}>
        <Switch checked={on} onCheckedChange={(next) => set({ on: next })} aria-label={`Switch to ${preset.name} by time`} />
      </Row>
      {on && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pb-3">
          <div className="flex flex-wrap gap-1" role="group" aria-label={`Days for ${preset.name}`}>
            {DAYS.map(({ day, short, name }) => {
              const picked = days.includes(day);
              return (
                <Button
                  key={day}
                  variant={picked ? "default" : "outline"}
                  size="sm"
                  className="h-8 w-9 px-0"
                  aria-pressed={picked}
                  aria-label={name}
                  onClick={() => set({ days: picked ? days.filter((d) => d !== day) : [...days, day] })}
                >
                  {short}
                </Button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <TimeField value={from} aria-label={`${preset.name} starts`} onChange={(v) => v && set({ from: v })} className="w-32 px-2" />
            to
            <TimeField value={to} aria-label={`${preset.name} ends`} onChange={(v) => v && set({ to: v })} className="w-32 px-2" />
          </div>
        </div>
      )}
    </>
  );
}

function PresetItem({ preset, active, first, last, full }: { preset: Preset; active: boolean; first: boolean; last: boolean; full: boolean }) {
  const [open, setOpen] = useState(false);
  const { id, name } = preset;
  return (
    <li className="py-3 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <NameField preset={preset} />
        {active && <span className="text-xs text-muted-foreground">Active</span>}
        <div className="flex items-center gap-1">
          <IconButton icon={ArrowUp} variant="ghost" label={`Move ${name} up`} disabled={first} onClick={() => presets.move(id, -1)} />
          <IconButton icon={ArrowDown} variant="ghost" label={`Move ${name} down`} disabled={last} onClick={() => presets.move(id, 1)} />
          <IconButton icon={Copy} variant="ghost" label={`Duplicate ${name}`} disabled={full} onClick={() => presets.duplicate(id)} />
          <IconButton icon={Trash2} variant="ghost" label={`Delete ${name}`} onClick={() => presets.remove(id)} />
          <IconButton icon={ChevronDown} variant="ghost" label={`${name} options`} aria-expanded={open} onClick={() => setOpen(!open)} className={cn(open && "[&>svg]:rotate-180")} />
        </div>
      </div>
      <div className={cn("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div ref={(el) => el && (el.inert = !open)} className="-mx-1 min-h-0 overflow-hidden px-1">
          <div className="pb-1 pt-3">
            <Row
              title="Include the look"
              description={`Uses the ${preset.look || preset.spareLook ? "saved" : "current"} colours, corners, glass, spacing, text size and animation speed.`}
            >
              <Switch checked={!!preset.look} onCheckedChange={(on) => presets.setLook(id, on)} aria-label={`Include the look in ${name}`} />
            </Row>
            <Schedule preset={preset} />
            <Row title="Shortcut" description="">
              <Button variant="outline" size="sm" onClick={() => appUi.setSettingsSection("keymap#general")} aria-label={`Shortcut for ${name}`}>
                {keyLabel(presetKeyId(id))}
              </Button>
            </Row>
          </div>
        </div>
      </div>
    </li>
  );
}

export function PresetSettings() {
  const { presets: list, active } = usePresets();
  useKeymapOverrides();
  const [saving, setSaving] = useState(false);
  const full = list.length >= MAX_PRESETS;

  return (
    <div className="py-3 last:pb-0">
      <Row title="Layout presets" description={full ? `${MAX_PRESETS} presets at most.` : "The cards of every page, saved under a name."}>
        <Button size="sm" disabled={full} onClick={() => setSaving(true)}>
          Save this layout as…
        </Button>
      </Row>
      {list.length > 0 && (
        <ul aria-label="Layout presets" className="pt-1">
          {list.map((p, i) => (
            <PresetItem key={p.id} preset={p} active={p.id === active} first={i === 0} last={i === list.length - 1} full={full} />
          ))}
        </ul>
      )}
      <SavePresetDialog open={saving} onOpenChange={setSaving} />
    </div>
  );
}
