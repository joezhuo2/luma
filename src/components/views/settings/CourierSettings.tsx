import { toast } from "@/lib/app/toast";
import { useMailStatus, useSaveMailAi, useSaveMailCache } from "@/hooks/useMail";
import type { AiChoice } from "@/lib/ai/ai";
import { AiModelInput, AiProviderSelect } from "@/components/AiAreaFields";
import { Row } from "@/components/views/settings/rows";
import { mailAutoFetchSettings, MAX_MAIL_AUTO_FETCH_MINUTES, useMailAutoFetchMinutes } from "@/lib/settings/mailAutoFetchSettings";
import { KeyForm, NumberInput, SAVED_HERE } from "@/components/views/settings/inputs";

export function CourierSettings() {
  const status = useMailStatus();
  const save = useSaveMailAi();
  const ai = status.data?.ai;
  const cache = status.data?.cache;
  const saveCache = useSaveMailCache();
  const autoFetch = useMailAutoFetchMinutes();
  const saveDays = (key: "fetchDays" | "retainDays", draft: string) => {
    const days = Number.parseInt(draft, 10);
    if (Number.isNaN(days)) return;
    saveCache.mutate({ [key]: days }, { onError: (err) => toast.error("Could not save The Courier settings", { description: (err as Error).message }) });
  };
  const disabled = !ai || save.isPending;
  const submit = (body: { provider?: AiChoice; model?: string; apiKey?: string | null }, done: string, onDone?: () => void) =>
    save.mutate(body, {
      onSuccess: () => {
        onDone?.();
        toast.success(done);
      },
      onError: (err) => toast.error("Could not save The Courier settings", { description: (err as Error).message }),
    });
  const missingKey = ai && ai.provider !== "none" && !ai.configured ? " This provider is not set up yet: do that in the AI section, or add a key below." : "";

  return (
    <>
      <Row
        title="AI provider"
        description={status.isError ? `Could not load settings: ${(status.error as Error).message}` : `Sorts the emails the keyword rules are unsure about by sending their sender, subject and preview to this provider. None keeps keyword sorting only.${missingKey}`}
      >
        <AiProviderSelect value={ai?.provider} onChange={(provider) => submit({ provider, model: "" }, "Courier AI provider saved")} disabled={disabled} label="Courier AI provider" />
      </Row>
      <Row title="Model" description="Blank uses the provider's default model from the AI section. A small, cheap model is enough for sorting mail.">
        <AiModelInput provider={ai?.provider} value={ai?.model ?? ""} onCommit={(model) => submit({ model }, "Courier model saved")} disabled={disabled} label="Courier AI model" />
      </Row>
      <Row title="API key override" description={`Optional. Blank uses the provider's key from the AI section. ${SAVED_HERE}`}>
        <KeyForm
          label="Courier API key override"
          saved={Boolean(ai?.keyOverride)}
          placeholder="Optional"
          disabled={disabled || ai?.provider === "none"}
          onSave={(apiKey, clear) => submit({ apiKey }, "Courier API key saved", clear)}
          onRemove={() => submit({ apiKey: null }, "Courier API key removed")}
        />
      </Row>
      {cache && (
        <>
          <Row title="Fetch window" description="How far back The Courier looks for mail. A refresh only downloads mail that arrived since the last one.">
            <NumberInput value={cache.fetchDays} min={1} max={90} unit="days" label="Days of mail to fetch" onCommit={(v) => saveDays("fetchDays", v)} />
          </Row>
          <Row title="Keep cached mail for" description="Mail already downloaded stays on the dashboard this long, then is removed from this computer. Never shorter than the fetch window.">
            <NumberInput value={cache.retainDays} min={cache.fetchDays} max={365} unit="days" label="Days to keep cached mail" onCommit={(v) => saveDays("retainDays", v)} />
          </Row>
        </>
      )}
      <Row title="Auto fetch in the background" description="Refreshes mail every this many minutes, even from the tray, and notifies you of new mail. 0 turns it off.">
        <NumberInput value={autoFetch} min={0} max={MAX_MAIL_AUTO_FETCH_MINUTES} unit="minutes" label="Auto fetch mail every N minutes" onCommit={mailAutoFetchSettings.setMinutes} />
      </Row>
    </>
  );
}
