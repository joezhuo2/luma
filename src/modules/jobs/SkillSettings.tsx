import { useId, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { errorText } from "@/modules/observatory/errorText";
import { prefOf, readFeeds, readList, readPrefs, setList, setPref, writeFeeds } from "./preferences";
import { Field, SectionTitle } from "./shared";
import { patchByKey } from "./useTrackerSync";
import { readSkill, writeSkill, type SkillFiles } from "./skill";
import { useStored } from "@/lib/data/stored";
import { cardKey, readTracker, type RowPatch } from "./tracker";

const APPLY = "Apply settings";
const WEIGHTS = "Scoring weights";
const SEARCH = "Search";
const LINKS = "Profile links";
const DEALS = "Deal-breakers";
const ANSWERS = "Form answers";
const FEEDS = "feeds";
const CUTOFF = "Score cutoff";

const NUMBERS = [
  { section: APPLY, label: CUTOFF, name: "Lowest score to apply, 0 to 100", min: 0, max: 100, fallback: "70" },
  { section: APPLY, label: "Batch size", name: "Applications in one run", min: 1, max: 25, fallback: "5" },
  { section: APPLY, label: "Forget seen postings after", name: "Days a seen posting is remembered", min: 1, max: 365, fallback: "30" },
];
const SWITCHES = [
  { label: "LinkedIn Jobs search", name: "Search LinkedIn Jobs" },
  { label: "Cover letter", name: "Write cover letters" },
];
const POINTS = [
  { label: "skills", name: "Skills", fallback: "35" },
  { label: "eligibility", name: "Eligibility", fallback: "25" },
  { label: "evidence", name: "Evidence", fallback: "20" },
  { label: "logistics", name: "Logistics", fallback: "10" },
  { label: "interest", name: "Interest", fallback: "10" },
];
const TEXTS = [
  { section: SEARCH, label: "Target roles", name: "Target roles" },
  { section: SEARCH, label: "Target locations", name: "Target locations" },
  { section: SEARCH, label: "Work terms wanted", name: "Work terms" },
  { section: SEARCH, label: "Title regex for `tools/fetch-jobs.mjs`", name: "Title pattern (regex)" },
  { section: SEARCH, label: "Location regex for `tools/fetch-jobs.mjs`", name: "Location pattern (regex)" },
  { section: LINKS, label: "GitHub handle", name: "GitHub handle" },
  { section: LINKS, label: "LinkedIn", name: "LinkedIn profile link" },
];

const idOf = (section: string, label: string) => `${section}:${label}`;

/** Checks the edits, or says what is wrong with the first bad one. */
function problem(edits: Record<string, string>): string | null {
  for (const n of [...NUMBERS, ...POINTS.map((p) => ({ ...p, section: WEIGHTS, min: 0, max: 1000 }))]) {
    const value = edits[idOf(n.section, n.label)];
    if (value === undefined) continue;
    const num = Number(value);
    if (!value.trim() || !Number.isInteger(num) || num < n.min || num > n.max) return `${n.name}: enter a whole number from ${n.min} to ${n.max}.`;
  }
  for (const t of TEXTS.filter((t) => t.name.includes("regex"))) {
    try {
      new RegExp(edits[idOf(t.section, t.label)] ?? "");
    } catch {
      return `${t.name} is not a valid pattern.`;
    }
  }
  return null;
}

/** The cutoff also decides which scored postings count as found, the same way the skill's own command does it. */
function resorted(tracker: string, cutoff: number): Map<string, RowPatch> {
  return new Map(
    readTracker(tracker).flatMap((r) => {
      if (r.score === null || (r.state !== "found" && r.state !== "skipped")) return [];
      const status = r.score >= cutoff ? "found" : "skipped";
      return status === r.state ? [] : [[cardKey(r), { status }] as const];
    }),
  );
}

export function SkillSettings({ files, hold, onClose }: { files: SkillFiles; hold: <T>(work: () => Promise<T>) => Promise<T>; onClose: () => void }) {
  const id = useId();
  const [edits, setEdits] = useStored<Record<string, string>>("luna-jobs-skill-form", {});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const prefs = readPrefs(files.preferences);
  const feeds = readFeeds(files.companies);
  const now = (section: string, label: string, fallback = "") => edits[idOf(section, label)] ?? (prefOf(prefs, section, label)?.value || fallback);
  const list = (section: string) => edits[section] ?? readList(files.preferences, section);
  const set = (key: string, value: string) => setEdits((e) => ({ ...e, [key]: value }));
  const close = () => {
    setEdits(null);
    onClose();
  };

  const save = async () => {
    const bad = problem(edits);
    if (bad) return setError(bad);
    if (POINTS.every((p) => Number(now(WEIGHTS, p.label, p.fallback)) === 0)) return setError("At least one scoring weight has to be above 0.");
    setError(null);
    setSaving(true);
    try {
      const companies = edits[FEEDS] === undefined ? null : writeFeeds(edits[FEEDS]);
      await hold(async () => {
        const fresh = await readSkill(files.dir);
        let text = fresh.preferences;
        for (const { section, label } of [...NUMBERS, ...SWITCHES.map((s) => ({ ...s, section: APPLY })), ...POINTS.map((p) => ({ ...p, section: WEIGHTS })), ...TEXTS]) {
          const value = edits[idOf(section, label)];
          if (value !== undefined) text = setPref(text, section, label, value);
        }
        for (const section of [DEALS, ANSWERS]) if (edits[section] !== undefined) text = setList(text, section, edits[section]);
        if (text !== fresh.preferences) await writeSkill(files.dir, "preferences", fresh.preferences, text);
        if (companies !== null && companies !== fresh.companies) await writeSkill(files.dir, "companies", fresh.companies, companies);
        const cutoff = edits[idOf(APPLY, CUTOFF)];
        const moved = cutoff === undefined ? null : resorted(fresh.tracker, Number(cutoff));
        if (moved?.size) await patchByKey(files.dir, moved);
      });
      close();
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  const number = (section: string, { label, name, min, max, fallback }: { label: string; name: string; min: number; max: number; fallback: string }) => (
    <Field key={label} label={name} htmlFor={`${id}-${label}`}>
      <NumberInput id={`${id}-${label}`} min={min} max={max} value={now(section, label, fallback)} onChange={(e) => set(idOf(section, label), e.target.value)} />
    </Field>
  );
  const area = (key: string, label: string, value: string, rows: number, placeholder: string) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Textarea id={`${id}-${key}`} data-private rows={rows} value={value} placeholder={placeholder} spellCheck={false} onChange={(e) => set(key, e.target.value)} className="resize-y text-xs" />
    </Field>
  );

  return (
    <ModalDialog onClose={onClose} locked={saving} className="flex max-h-[90dvh] max-w-2xl flex-col">
      <form
        className="flex min-h-0 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <DialogPrimitive.Title className="p-5 pb-3 text-base font-semibold">Job search settings</DialogPrimitive.Title>
        <div className="min-h-0 space-y-6 overflow-y-auto overscroll-contain px-5 pb-5 scrollbar-thin">
          <section className="space-y-3">
            <SectionTitle>Search and apply</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-3 sm:items-end">{NUMBERS.map((n) => number(APPLY, n))}</div>
            {SWITCHES.map((s) => (
              <div key={s.label} className="flex min-h-8 items-center justify-between gap-4 text-sm">
                <label htmlFor={`${id}-${s.label}`} className="min-w-0">
                  {s.name}
                  {s.label.startsWith("LinkedIn") && <span className="block text-xs text-muted-foreground">LinkedIn forbids automated browsing, so this puts your account at some risk.</span>}
                </label>
                <Switch id={`${id}-${s.label}`} checked={now(APPLY, s.label) === "on"} onCheckedChange={(on) => set(idOf(APPLY, s.label), on ? "on" : "off")} />
              </div>
            ))}
          </section>
          <section className="space-y-3">
            <SectionTitle>What you look for</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              {TEXTS.map((t) => (
                <Field key={t.label} label={t.name} htmlFor={`${id}-${t.label}`}>
                  <Input id={`${id}-${t.label}`} data-private value={now(t.section, t.label)} maxLength={1000} onChange={(e) => set(idOf(t.section, t.label), e.target.value)} />
                </Field>
              ))}
            </div>
            {area(DEALS, "Deal-breakers, one on each line", list(DEALS), 3, "No unpaid roles")}
          </section>
          <section className="space-y-3">
            <SectionTitle>Points in a score</SectionTitle>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">{POINTS.map((p) => number(WEIGHTS, { ...p, min: 0, max: 1000 }))}</div>
          </section>
          <section className="space-y-3">
            <SectionTitle>Forms and companies</SectionTitle>
            {area(ANSWERS, "Answers for application forms, one on each line", list(ANSWERS), 8, "City: Toronto")}
            {feeds === null && edits[FEEDS] === undefined ? (
              <p className="text-xs text-muted-foreground">me/companies.json could not be read, so its companies can only be changed in the file.</p>
            ) : (
              area(FEEDS, "Companies whose job boards are read", edits[FEEDS] ?? feeds ?? "", 6, "greenhouse: stripe, figma")
            )}
          </section>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 p-5 pt-3">
          {error && (
            <p role="alert" className="mr-auto min-w-0 flex-1 basis-56 text-xs text-destructive">
              {error}
            </p>
          )}
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? "Saving..." : "Save settings"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
