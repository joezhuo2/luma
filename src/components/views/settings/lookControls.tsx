import { useEffect, useId, useState } from "react";
import { RotateCcw } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Row } from "@/components/views/settings/rows";
import { FONT_NAME } from "@/lib/settings/palette";

export const SAME = "same";
const OTHER = "other";
export const SWATCH = "h-7 w-7 rounded-full ring-1 ring-white/20 transition-transform hover:scale-110 active:scale-95 motion-reduce:transition-none";

export function LookRow({ title, changed, scoped, onReset, children }: { title: string; changed: boolean; scoped: boolean; onReset: () => void; children: React.ReactNode }) {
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

function installed(font: string): boolean {
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) return true;
  const width = (family: string) => {
    pen.font = `72px ${family}`;
    return pen.measureText("mmmmmmwwlliQ&0").width;
  };
  return ["monospace", "serif"].some((base) => width(`"${font}", ${base}`) !== width(base));
}

export function FontChoice({ value, fonts, label, scoped, onPick }: { value: string | null; fonts: readonly string[]; label: string; scoped: boolean; onPick: (font: string | null) => void }) {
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
