import type { ReactNode } from "react";
import { AiModelInput } from "@/components/AiAreaFields";
import { ThemedSelect } from "@/components/ui/field-controls";
import { AI_PROVIDER_LABELS, type AiChoice } from "@/lib/ai/ai";
import { AI_FEATURES, assistantSettings, useAssistantSettings } from "@/lib/settings/assistantSettings";

type RowType = (props: { title: string; description: string; children: ReactNode }) => ReactNode;

const CHOICES = Object.entries(AI_PROVIDER_LABELS).map(([value, label]) => ({ value, label }));

export function AssistantFeatures({ Row, desktop }: { Row: RowType; desktop: boolean }) {
  const { features } = useAssistantSettings();
  return (
    <>
      {AI_FEATURES.filter((f) => desktop || f.id !== "downloads").map(({ id, label, hint }) => {
        const own = features[id];
        const off = id === "downloads";
        return (
          <Row key={id} title={label} description={hint}>
            {own && own.aiProvider !== "none" && <AiModelInput provider={own.aiProvider} value={own.aiModel} onCommit={(aiModel) => assistantSettings.setFeature(id, { aiModel })} label={`${label} AI model`} />}
            <ThemedSelect
              aria-label={`${label} AI provider`}
              className="w-40"
              value={own?.aiProvider ?? (off ? "none" : "same")}
              options={off ? CHOICES : [{ value: "same", label: "Same as above" }, ...CHOICES]}
              onChange={(v) => assistantSettings.setFeature(id, v === "same" ? null : { aiProvider: v as AiChoice, aiModel: "" })}
            />
          </Row>
        );
      })}
    </>
  );
}
