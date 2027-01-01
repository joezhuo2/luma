import { HINT_KINDS, HINT_LABEL } from "@/lib/items/hints";
import { hintStore, useHintSettings } from "@/lib/items/hintStore";
import { Lightbulb } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Row, Section } from "@/components/views/settings/rows";

export function HintSettings() {
  const { on, off } = useHintSettings();
  return (
    <Section id="hints" icon={Lightbulb} title="Hints">
      <Row title="Show hints" description="A quiet line on an item or page when another section knows something useful. Worked out on this device, never with AI.">
        <Switch checked={on} onCheckedChange={(next) => hintStore.setOn(next)} />
      </Row>
      {HINT_KINDS.map((kind) => (
        <Row key={kind} title={HINT_LABEL[kind].title} description={`${HINT_LABEL[kind].description}.`}>
          <Switch disabled={!on} checked={!off.includes(kind)} onCheckedChange={(next) => hintStore.setKind(kind, next)} />
        </Row>
      ))}
    </Section>
  );
}
