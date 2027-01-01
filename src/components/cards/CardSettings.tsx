import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { PillTabs } from "@/components/ui/pill-tabs";
import { Switch } from "@/components/ui/switch";
import { cardLayouts, useCardLayout, type CardSize, type CardValue, type CardValues } from "@/lib/cards/cardLayout";
import { cardAccent, cardSettings, TITLE_MAX, type CardDef, type CardField } from "./card";

const NONE: CardValues = {};

function NumberField({ field, value, onChange }: { field: CardField & { type: "number" }; value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <NumberInput
      aria-label={field.label}
      min={field.min}
      max={field.max}
      step={1}
      value={draft ?? String(value)}
      containerClassName="w-24"
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        const next = Number(e.target.value);
        setDraft(e.target.value);
        if (e.target.value && Number.isInteger(next) && next >= field.min && next <= field.max) onChange(next);
      }}
    />
  );
}

export function CardSettings({ page, card, size }: { page: string; card: CardDef; size: CardSize }) {
  const saved = useCardLayout(page).settings[card.id] ?? NONE;
  const [resets, setResets] = useState(0);
  const values = cardSettings(card.settings, saved);
  const set = (key: string, value: CardValue) => cardLayouts.setValues(page, card.id, { ...saved, [key]: value });
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Title</p>
        <Input aria-label="Title" maxLength={TITLE_MAX} placeholder={card.label} value={typeof saved.title === "string" ? saved.title : ""} onChange={(e) => set("title", e.target.value)} />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Accent</p>
        <ColorPicker key={resets} label="Accent" value={cardAccent(saved)?.color ?? ""} onChange={(color) => set("accent", color)} />
      </div>
      {card.settings?.filter((field) => field.when?.(size) ?? true).map((field) =>
        field.type === "choice" ? (
          <div key={field.key} className="space-y-2">
            <p className="text-sm font-medium">{field.label}</p>
            <PillTabs radio label={field.label} items={field.options.map((o) => ({ ...o }))} value={values[field.key] as string} onChange={(id) => set(field.key, id)} />
          </div>
        ) : (
          <div key={field.key} className="flex min-h-10 items-center justify-between gap-4">
            <p className="min-w-0 text-sm font-medium">{field.label}</p>
            {field.type === "switch" ? (
              <Switch aria-label={field.label} checked={values[field.key] as boolean} onCheckedChange={(on) => set(field.key, on)} />
            ) : (
              <NumberField field={field} value={values[field.key] as number} onChange={(n) => set(field.key, n)} />
            )}
          </div>
        ),
      )}
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        disabled={!Object.keys(saved).length}
        onClick={() => {
          cardLayouts.setValues(page, card.id, {});
          setResets((n) => n + 1);
        }}
      >
        Reset card
      </Button>
    </div>
  );
}
