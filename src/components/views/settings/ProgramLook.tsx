import { useCallback, useEffect, useRef, useState } from "react";
import { ColorSwatchButton } from "@/components/ui/color-picker";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/lib/app/toast";
import { FontChoice, LookRow, SWATCH } from "@/components/views/settings/lookControls";
import { Row } from "@/components/views/settings/rows";
import { isDesktop } from "@/lib/native/platform";
import { MONO_FONTS } from "@/lib/settings/palette";
import { call } from "@/modules/taskbar/api";
import { Heading } from "@/modules/taskbar/rows";
import { errorText } from "@/lib/values";

const PROGRAMS = { taskbar: "Taskbar", files: "Luna Files", terminal: "Luna Terminal" } as const;
type Program = keyof typeof PROGRAMS;

const STANDARD = { accent: "#ffffff", good: "#57d68d", warn: "#f5b942", bad: "#ff7a70", font: "" };
type Style = typeof STANDARD;
const STATUS = [["good", "Good and gains"], ["warn", "Warnings"], ["bad", "Errors and losses"]] as const;
const TEXT_FONTS = ["Segoe UI Variable Text", "Segoe UI", "Bahnschrift", "Calibri", "Verdana", "Trebuchet MS"];

const WAIT_MS = 200;

export function ProgramLook() {
  const [styles, setStyles] = useState<Record<Program, Partial<Style>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [program, setProgram] = useState<Program>("taskbar");
  const waiting = useRef<{ program: Program; style: Partial<Style>; timer: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setStyles(await call<Record<Program, Partial<Style>>>("program_styles"));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const send = useCallback(async () => {
    const next = waiting.current;
    if (!next) return;
    clearTimeout(next.timer);
    waiting.current = null;
    try {
      await call("program_style_set", { program: next.program, style: next.style });
    } catch (err) {
      toast.error(errorText(err));
      void load();
    }
  }, [load]);

  useEffect(() => {
    if (!isDesktop()) return;
    void load();
    return () => void send();
  }, [load, send]);

  if (!isDesktop()) return null;
  if (failed) {
    return <Row title="Taskbar, Luna Files and Luna Terminal" description="Their look could not be read. Close Settings and open it again.">{null}</Row>;
  }

  const style = styles?.[program] ?? {};
  const change = (patch: Partial<Style>) => {
    setStyles((old) => old && { ...old, [program]: { ...old[program], ...patch } });
    if (waiting.current && waiting.current.program !== program) void send();
    const before = waiting.current;
    if (before) clearTimeout(before.timer);
    waiting.current = { program, style: { ...before?.style, ...patch }, timer: window.setTimeout(() => void send(), WAIT_MS) };
  };
  const row = (...fields: (keyof Style)[]) => ({
    changed: fields.some((f) => !!style[f]),
    scoped: false,
    onReset: () => change(Object.fromEntries(fields.map((f) => [f, ""]))),
  });
  const fonts = program === "terminal" ? MONO_FONTS : TEXT_FONTS;
  const name = PROGRAMS[program];

  return (
    <>
      <Heading>Taskbar, Luna Files and Luna Terminal</Heading>
      <Row title="Look of program" description="">
        <Select value={program} onValueChange={(v) => setProgram(v as Program)}>
          <SelectTrigger className="h-8 w-52" aria-label="Look of program">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(PROGRAMS) as Program[]).map((p) => (
              <SelectItem key={p} value={p}>{PROGRAMS[p]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <LookRow title={`${name} accent`} {...row("accent")}>
        <ColorSwatchButton value={style.accent || STANDARD.accent} onChange={(accent) => change({ accent })} label={`${name} accent`} className={SWATCH} />
      </LookRow>
      <LookRow title={`${name} status colours`} {...row("good", "warn", "bad")}>
        <div className="flex gap-2">
          {STATUS.map(([key, label]) => (
            <GlassTip key={key} label={label}>
              <span className="flex">
                <ColorSwatchButton value={style[key] || STANDARD[key]} onChange={(c) => change({ [key]: c })} label={`${name}: ${label}`} className={SWATCH} />
              </span>
            </GlassTip>
          ))}
        </div>
      </LookRow>
      <LookRow title={`${name} font`} {...row("font")}>
        <FontChoice key={program} value={style.font || null} fonts={fonts} label={`${name} font`} scoped={false} onPick={(font) => change({ font: font ?? "" })} />
      </LookRow>
    </>
  );
}
