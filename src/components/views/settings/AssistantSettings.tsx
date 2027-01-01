import { AssistantFeatures } from "@/components/AssistantFeatures";
import { AiModelInput, AiProviderSelect } from "@/components/AiAreaFields";
import { Row } from "@/components/views/settings/rows";
import { assistantSettings, useAssistantSettings } from "@/lib/settings/assistantSettings";

export function AssistantSettings({ desktop }: { desktop: boolean }) {
  const assistant = useAssistantSettings();
  return (
    <>
      <Row title="AI provider" description="Sorts what you log, answers questions about your life, writes your evening draft, prepares calls and drafts posts. The notes, trades, mail subjects and events a request needs are sent to this provider. None keeps these on simple rules.">
        <AiProviderSelect value={assistant.aiProvider} onChange={(aiProvider) => assistantSettings.set({ aiProvider, aiModel: "" })} label="Assistant AI provider" />
      </Row>
      <Row title="AI model" description="Leave empty to use the provider's default model from the AI section.">
        <AiModelInput provider={assistant.aiProvider} value={assistant.aiModel} onCommit={(aiModel) => assistantSettings.set({ aiModel })} label="Assistant AI model" />
      </Row>
      <AssistantFeatures Row={Row} desktop={desktop} />
    </>
  );
}
