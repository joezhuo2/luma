import { AiModelInput, AiProviderSelect } from "@/components/AiAreaFields";
import { Row } from "@/components/views/settings/rows";
import { ThemedSelect } from "@/components/ui/field-controls";
import { CARD_PERIODS, type CardPeriod, useVaultSettings, vaultSettings } from "@/lib/settings/vaultSettings";

export function FinancialsSettings({ desktop }: { desktop: boolean }) {
  const vault = useVaultSettings();
  return (
    <>
      {desktop && (
        <Row title="Taskbar charts" description="How far back cash flow and spending go on the taskbar's Vault card.">
          <ThemedSelect aria-label="Taskbar charts" className="w-40" value={vault.cardPeriod} options={[...CARD_PERIODS]} onChange={(v) => vaultSettings.setCardPeriod(v as CardPeriod)} />
        </Row>
      )}
      <Row title="AI categories" description="Picks a category for mail and bank imports that your rules and past transactions don't match. Only the transaction names and your category names are sent to this provider. None turns it off. Default None.">
        <AiProviderSelect value={vault.aiProvider} onChange={vaultSettings.setAiProvider} label="Vault AI provider" />
      </Row>
      <Row title="AI model" description="Blank uses the provider's default model from the AI section.">
        <AiModelInput provider={vault.aiProvider} value={vault.aiModel} onCommit={vaultSettings.setAiModel} label="Vault AI model" />
      </Row>
    </>
  );
}
