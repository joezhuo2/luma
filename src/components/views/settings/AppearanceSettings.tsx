import { useEffect, useId, useState, type CSSProperties } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ColorSwatchButton } from "@/components/ui/color-picker";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { TAB_INFO } from "@/components/layout/Navigation";
import { useInstalledModules } from "@/lib/installedModules";
import { DEFAULT_LOOK, GLASS_RANGE, RADIUS_RANGE, TEXT_RANGE, look, lookVars, useLook, type Look, type LookPatch, type MotionSpeed, type Spacing } from "@/lib/look";
import { COLOUR_THEMES, colourTheme, coloursOf, DEFAULT_PALETTE, DEFAULT_STATUS, FONT_NAME, FONTS, MONO_FONTS, NO_COLOURS, STATUSES, type Colours, type Status } from "@/lib/palette";
import { perfSettings, usePerfSettings } from "@/lib/perfSettings";
import { themeSettings, useThemeSettings, type Theme } from "@/lib/themeSettings";
import { cn } from "@/lib/utils";
import { MODULE_IDS, type TabId } from "@/modules/registry";

const WHOLE_APP = "app";
const SAME = "same";
const CUSTOM = "custom";
const OTHER = "other";
const SWATCH = "h-7 w-7 rounded-full ring-1 ring-white/20 transition-transform hover:scale-110 active:scale-95 motion-reduce:transition-none";

const SPACING_LABELS: Record<Spacing, string> = { compact: "Compact", normal: "Normal", roomy: "Roomy" };
const STATUS_LABELS: Record<Status, string> = { good: "Good and gains", warn: "Warnings", bad: "Errors and losses", info: "Information" };
const MOTION_LABELS: Record<MotionSpeed, string> = { off: "Off", slow: "Slow", normal: "Normal", fast: "Fast" };

function Preview({ shown }: { shown: Look }) {
  const [on, setOn] = useState(true);
  return (
    <div
      role="group"
      aria-label="Preview"
      style={lookVars(shown) as CSSProperties}
      className="look-glass mb-3 rounded-2xl bg-background bg-[linear-gradient(120deg,hsl(var(--primary)/0.35),transparent_45%,hsl(var(--glow-emerald)/0.3))] p-4"
    >
      <div className="glass-card flex flex-wrap font-sans items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="truncate text-sm font-semibold">Card title</p>
          <p className="text-xs text-muted-foreground">Text on glass, with an <span className="text-primary">accent</span>.</p>
          <div className="flex h-8 items-end gap-1" aria-hidden>
            {[60, 90, 45, 75, 55, 100, 70, 85].map((height, i) => (
              <span key={i} className="w-3 rounded-t" style={{ height: `${height}%`, background: `hsl(var(--chart-${i + 1}))` }} />
            ))}
          </div>
          <p className="flex flex-wrap gap-x-3 font-mono text-xs">
            <span className="text-emerald-400">+12.4%</span>
            <span className="text-amber-400">Due soon</span>
            <span className="text-red-400">-3.1%</span>
            <span className="text-sky-400">New</span>
          </p>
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

function installed(font: string): boolean {
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) return true;
  const width = (family: string) => {
    pen.font = `72px ${family}`;
    return pen.measureText("mmmmmmwwlliQ&0").width;
  };
  return ["monospace", "serif"].some((base) => width(`"${font}", ${base}`) !== width(base));
}

function FontChoice({ value, fonts, label, scoped, onPick }: { value: string | null; fonts: readonly string[]; label: string; scoped: boolean; onPick: (font: string | null) => void }) {
  const problemId = useId();
  const known = value === null || fonts.includes(value);
  const [other, setOther] = useState(!known);
  const [name, setName] = useState(known ? "" : value);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    setOther(!known);
    setName(known ? "" : value);
    setProblem("");
  }, [known, value]);
  const shown = (font: string) => font.replace(" Variable", "");

  const commit = () => {
    const next = name.trim();
    if (!next) return;
    if (!FONT_NAME.test(next) || !installed(next)) return setProblem(`${next} is not installed on this PC. Check the name in Windows Settings, Fonts.`);
    setProblem("");
    if (next !== value) onPick(next);
  };

  return (
    <div className="flex w-52 flex-col gap-2">
      <Select
        value={other ? OTHER : (value ?? (scoped ? SAME : fonts[0]))}
        onValueChange={(v) => {
          setProblem("");
          if (v === OTHER) return setOther(true);
          setOther(false);
          onPick(v === SAME || (!scoped && v === fonts[0]) ? null : v);
        }}
      >
        <SelectTrigger className="h-8 w-52" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {scoped && <SelectItem value={SAME}>Same as the app</SelectItem>}
          {fonts.map((font) => (
            <SelectItem key={font} value={font}><span style={{ fontFamily: `"${font}"` }}>{shown(font)}</span></SelectItem>
          ))}
          <SelectItem value={OTHER}>Other font</SelectItem>
        </SelectContent>
      </Select>
      {other && (
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          placeholder="Font name"
          aria-label={`${label} name`}
          aria-invalid={!!problem}
          aria-describedby={problem ? problemId : undefined}
          className="h-8"
        />
      )}
      {problem && <p id={problemId} role="alert" className="text-xs text-red-400">{problem}</p>}
    </div>
  );
}

function ThemeDots({ colours }: { colours: Colours }) {
  return (
    <span className="flex gap-1" aria-hidden>
      {(colours.palette ?? DEFAULT_PALETTE).slice(0, 4).map((c) => <span key={c} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />)}
    </span>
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
  const group = (fields: (keyof Look)[]) => ({ changed: fields.some(changed), scoped: id !== null, onReset: () => fields.forEach((f) => reset(f)) });
  const palette = shown.palette ?? DEFAULT_PALETTE;
  const ownColours = coloursOf({ ...NO_COLOURS, ...own });
  const theme = id && colourTheme(ownColours) === COLOUR_THEMES[0].id ? SAME : colourTheme(id ? ownColours : coloursOf(shown));
  const pickTheme = (next: string) => {
    setDraft({});
    look.setColours(id, COLOUR_THEMES.find((t) => t.id === next)?.colours ?? NO_COLOURS);
  };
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
      <LookRow title="Colour theme" {...group(Object.keys(NO_COLOURS) as (keyof Colours)[])}>
        <Select value={theme} onValueChange={pickTheme}>
          <SelectTrigger className="h-8 w-52" aria-label="Colour theme">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {id && <SelectItem value={SAME}>Same as the app</SelectItem>}
            {COLOUR_THEMES.slice(id ? 1 : 0).map((t) => (
              <SelectItem key={t.id} value={t.id}>
                <span className="flex items-center gap-2"><ThemeDots colours={t.colours} />{t.label}</span>
              </SelectItem>
            ))}
            {theme === CUSTOM && <SelectItem value={CUSTOM} disabled>Custom</SelectItem>}
          </SelectContent>
        </Select>
      </LookRow>
      <LookRow title="Accent colour" {...row("accent")}>
        <ColorSwatchButton
          value={shown.accent ?? "hsl(var(--primary))"}
          onChange={(accent) => commit({ accent })}
          label="Accent colour"
          swatches={palette}
          className={SWATCH}
        />
      </LookRow>
      <LookRow title="Background" {...row("surface")}>
        <ColorSwatchButton value={shown.surface ?? "hsl(var(--background))"} onChange={(surface) => commit({ surface })} label="Background" className={SWATCH} />
      </LookRow>
      <LookRow title="Chart and suggested colours" {...row("palette")}>
        <div className="flex flex-wrap gap-2">
          {palette.map((c, i) => (
            <ColorSwatchButton key={i} value={c} onChange={(next) => commit({ palette: palette.map((old, n) => (n === i ? next : old)) })} label={`Chart colour ${i + 1}`} className={SWATCH} />
          ))}
        </div>
      </LookRow>
      <LookRow title="Status colours" {...group(STATUSES)}>
        <div className="flex gap-2">
          {STATUSES.map((s) => (
            <GlassTip key={s} label={STATUS_LABELS[s]}>
              <span className="flex">
                <ColorSwatchButton value={shown[s] ?? DEFAULT_STATUS[s]} onChange={(next) => commit({ [s]: next })} label={STATUS_LABELS[s]} className={SWATCH} />
              </span>
            </GlassTip>
          ))}
        </div>
      </LookRow>
      <LookRow title="Font" {...row("font")}>
        <FontChoice key={`font-${scope}`} value={id ? (own.font ?? null) : shown.font} fonts={FONTS} label="Font" scoped={id !== null} onPick={(font) => (font ? commit({ font }) : reset("font"))} />
      </LookRow>
      <LookRow title="Code font" {...row("mono")}>
        <FontChoice key={`mono-${scope}`} value={id ? (own.mono ?? null) : shown.mono} fonts={MONO_FONTS} label="Code font" scoped={id !== null} onPick={(mono) => (mono ? commit({ mono }) : reset("mono"))} />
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
