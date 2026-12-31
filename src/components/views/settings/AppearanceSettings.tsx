import { useState, type CSSProperties } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ColorSwatchButton } from "@/components/ui/color-picker";
import { IconButton } from "@/components/ui/icon-button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { TAB_INFO } from "@/components/layout/Navigation";
import { HABIT_COLORS } from "@/lib/habits";
import { useInstalledModules } from "@/lib/installedModules";
import { DEFAULT_LOOK, GLASS_RANGE, RADIUS_RANGE, TEXT_RANGE, look, lookVars, useLook, type Look, type LookPatch, type MotionSpeed, type Spacing } from "@/lib/look";
import { perfSettings, usePerfSettings } from "@/lib/perfSettings";
import { themeSettings, useThemeSettings, type Theme } from "@/lib/themeSettings";
import { cn } from "@/lib/utils";
import { MODULE_IDS, type TabId } from "@/modules/registry";

const WHOLE_APP = "app";
const SAME = "same";

const SPACING_LABELS: Record<Spacing, string> = { compact: "Compact", normal: "Normal", roomy: "Roomy" };
const MOTION_LABELS: Record<MotionSpeed, string> = { off: "Off", slow: "Slow", normal: "Normal", fast: "Fast" };

function Preview({ shown }: { shown: Look }) {
  const [on, setOn] = useState(true);
  return (
    <div
      role="group"
      aria-label="Preview"
      style={lookVars(shown) as CSSProperties}
      className="look-glass mb-3 rounded-2xl bg-[linear-gradient(120deg,hsl(var(--primary)/0.35),transparent_45%,hsl(var(--glow-emerald)/0.3))] p-4"
    >
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="truncate text-sm font-semibold">Card title</p>
          <p className="text-xs text-muted-foreground">Text on glass, with an <span className="text-primary">accent</span>.</p>
          <div className="h-1 w-32 overflow-hidden rounded-full bg-white/10">
            <div
              key={shown.motion}
              className={cn("h-full w-2/3 rounded-full bg-primary", shown.motion !== "off" && "animate-in slide-in-from-left duration-500")}
            />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Switch checked={on} onCheckedChange={setOn} aria-label="Preview switch" />
          <span className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Button</span>
        </div>
      </div>
    </div>
  );
}

function LookRow({ title, changed, scoped, onReset, children }: { title: string; changed: boolean; scoped: boolean; onReset: () => void; children: React.ReactNode }) {
  return (
    <Row title={title} description={scoped && !changed ? "Same as the app" : ""}>
      {children}
      <IconButton
        icon={RotateCcw}
        variant="ghost"
        label={scoped ? `${title}: same as the app` : `${title}: back to default`}
        onClick={onReset}
        className={changed ? "" : "invisible"}
      />
    </Row>
  );
}

function RangeSlider({ value, range, unit, label, onDraft, onCommit }: { value: number; range: { min: number; max: number; step: number }; unit: string; label: string; onDraft: (v: number) => void; onCommit: (v: number) => void }) {
  return (
    <div className="flex items-center gap-3">
      <Slider className="w-40" {...range} value={[value]} onValueChange={([v]) => onDraft(v)} onValueCommit={([v]) => onCommit(v)} aria-label={label} />
      <span className="w-11 text-right text-xs tabular-nums text-muted-foreground">{value}{unit}</span>
    </div>
  );
}

function Choice<T extends string>({ value, labels, label, scoped, onPick }: { value: T | typeof SAME; labels: Record<T, string>; label: string; scoped: boolean; onPick: (v: T | null) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onPick(v === SAME ? null : (v as T))}>
      <SelectTrigger className="h-8 w-52" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {scoped && <SelectItem value={SAME}>Same as the app</SelectItem>}
        {(Object.keys(labels) as T[]).map((id) => (
          <SelectItem key={id} value={id}>{labels[id]}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function LookSettings() {
  const state = useLook();
  const { reduceTransitions } = usePerfSettings();
  const { uninstalled } = useInstalledModules();
  const [scope, setScope] = useState<TabId | typeof WHOLE_APP>(WHOLE_APP);
  const [draft, setDraft] = useState<LookPatch>({});
  const id = scope === WHOLE_APP ? null : scope;
  const app: Look = { ...state.app, motion: reduceTransitions ? "off" : state.app.motion };
  const own = id ? (state.sections[id] ?? {}) : {};
  const shown: Look = { ...app, ...own, ...draft };
  const changed = (field: keyof Look) => (id ? field in own : app[field] !== DEFAULT_LOOK[field]);
  const anyChanged = (Object.keys(DEFAULT_LOOK) as (keyof Look)[]).some(changed);

  const commit = (patch: LookPatch) => {
    setDraft({});
    look.set(id, patch);
  };
  const setMotion = (motion: MotionSpeed) => {
    if (id) return look.set(id, { motion });
    perfSettings.setSwitch("reduceTransitions", motion === "off");
    if (motion !== "off") look.set(null, { motion });
  };
  const reset = (field?: keyof Look) => {
    setDraft({});
    look.clear(id, field);
    if (!id && (!field || field === "motion")) perfSettings.setSwitch("reduceTransitions", false);
  };
  const row = (field: keyof Look) => ({ changed: changed(field), scoped: id !== null, onReset: () => reset(field) });
  const sections = MODULE_IDS.filter((m) => m !== "terminal" && !uninstalled.includes(m));

  return (
    <>
      <Row title="Look of" description="">
        {anyChanged && (
          <Button variant="outline" size="sm" onClick={() => reset()}>
            <RotateCcw /> Reset all
          </Button>
        )}
        <Select value={scope} onValueChange={(v) => { setDraft({}); setScope(v as TabId | typeof WHOLE_APP); }}>
          <SelectTrigger className="h-8 w-52" aria-label="Look of">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={WHOLE_APP}>The whole app</SelectItem>
            {sections.map((m) => (
              <SelectItem key={m} value={m}>{TAB_INFO[m].label}{state.sections[m] ? " (changed)" : ""}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <div className="pt-3">
        <Preview shown={shown} />
      </div>
      <LookRow title="Accent colour" {...row("accent")}>
        <ColorSwatchButton
          value={shown.accent ?? "hsl(var(--primary))"}
          onChange={(accent) => commit({ accent })}
          label="Accent colour"
          swatches={HABIT_COLORS}
          className="h-7 w-7 rounded-full ring-1 ring-white/20 transition-transform hover:scale-110 active:scale-95 motion-reduce:transition-none"
        />
      </LookRow>
      <LookRow title="Card corners" {...row("radius")}>
        <RangeSlider value={shown.radius} range={RADIUS_RANGE} unit=" px" label="Card corners" onDraft={(radius) => setDraft({ radius })} onCommit={(radius) => commit({ radius })} />
      </LookRow>
      <LookRow title="Glass strength" {...row("glass")}>
        <RangeSlider value={shown.glass} range={GLASS_RANGE} unit="%" label="Glass strength" onDraft={(glass) => setDraft({ glass })} onCommit={(glass) => commit({ glass })} />
      </LookRow>
      <LookRow title="Spacing" {...row("spacing")}>
        <Choice value={id && !own.spacing ? SAME : shown.spacing} labels={SPACING_LABELS} label="Spacing" scoped={id !== null} onPick={(spacing) => (spacing ? commit({ spacing }) : reset("spacing"))} />
      </LookRow>
      <LookRow title="Text size" {...row("text")}>
        <RangeSlider value={shown.text} range={TEXT_RANGE} unit="%" label="Text size" onDraft={(text) => setDraft({ text })} onCommit={(text) => commit({ text })} />
      </LookRow>
      <LookRow title="Animation speed" {...row("motion")}>
        <Choice value={id && !own.motion ? SAME : shown.motion} labels={MOTION_LABELS} label="Animation speed" scoped={id !== null} onPick={(motion) => (motion ? setMotion(motion) : reset("motion"))} />
      </LookRow>
    </>
  );
}

export function AppearanceSettings() {
  const { theme, fluxLines } = useThemeSettings();
  return (
    <>
      <Row title="Theme" description="Default is black and white with glass cards and an animated Flux Lines background. Orbit keeps the original colours and the per-page backgrounds.">
        <Select value={theme} onValueChange={(v) => themeSettings.setTheme(v as Theme)}>
          <SelectTrigger className="h-8 w-52" aria-label="Theme">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Default</SelectItem>
            <SelectItem value="orbit">Orbit</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      {theme === "default" && (
        <Row title="Flux Lines background" description="The animated lines behind every page in the Default theme. Turn off for a plain black background. Still backdrops freezes it to one frame.">
          <Switch checked={fluxLines} onCheckedChange={themeSettings.setFluxLines} aria-label="Flux Lines background" />
        </Row>
      )}
      <LookSettings />
    </>
  );
}
