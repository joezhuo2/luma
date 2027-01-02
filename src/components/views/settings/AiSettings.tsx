import { toast } from "@/lib/app/toast";
import { AiPlans } from "@/components/AiPlans";
import { type AiConfigPatch, type AiProvider, CLAUDE_MODELS, useAiStatus, useSaveAiConfig } from "@/lib/ai/ai";
import type { BrowserApp, BrowserRule } from "@/lib/ai/claudeBrowser";
import { CommitInput } from "@/components/AiAreaFields";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { KeyForm, SAVED_HERE } from "@/components/views/settings/inputs";

export function AiSettings() {
  const status = useAiStatus();
  const save = useSaveAiConfig();
  const ai = status.data;
  const disabled = !ai || save.isPending;
  const submit = (patch: AiConfigPatch, done: string, onDone?: () => void) =>
    save.mutate(patch, {
      onSuccess: () => {
        onDone?.();
        toast.success(done);
      },
      onError: (err) => toast.error("Could not save the AI settings", { description: err.message }),
    });
  const keyForm = (provider: AiProvider, label: string, saved: boolean, placeholder: string) => (
    <KeyForm
      label={label}
      saved={saved}
      placeholder={placeholder}
      disabled={disabled}
      onSave={(apiKey, clear) => submit({ [provider]: { apiKey } }, `${label} saved`, clear)}
      onRemove={() => submit({ [provider]: { apiKey: null } }, `${label} removed`)}
    />
  );
  const textInput = (provider: AiProvider, field: "baseUrl" | "model", label: string, value: string | undefined) => (
    <CommitInput value={value ?? ""} label={label} disabled={disabled} onCommit={(v) => submit({ [provider]: { [field]: v } }, `${label} saved`)} />
  );
  const claudeModel = ai?.claude.model;
  const claudeModels = claudeModel && !CLAUDE_MODELS.some((m) => m.id === claudeModel) ? [...CLAUDE_MODELS, { id: claudeModel, label: claudeModel }] : CLAUDE_MODELS;

  return (
    <>
      <AiPlans
        Row={Row}
        claudeSwitch={
          <Switch
            checked={Boolean((save.isPending ? save.variables.claude?.subscription : undefined) ?? ai?.claude.subscription)}
            onCheckedChange={(subscription) => submit({ claude: { subscription } }, subscription ? "Claude runs on your subscription" : "Claude subscription turned off")}
            disabled={disabled}
            aria-label="Use my Claude subscription"
          />
        }
      />
      <Row
        title="Claude may use the browser"
        description="In every chat that runs on Claude Code. Ask shows Allow and Deny in the chat, and again before each click, entry or upload. The Signal's Run today and reels always use it, for reading only."
      >
        <Select value={ai?.claude.browser} onValueChange={(browser) => submit({ claude: { browser: browser as BrowserRule } }, "Browser setting saved")} disabled={disabled}>
          <SelectTrigger className="h-8 w-36" aria-label="Claude may use the browser">
            <SelectValue placeholder="Loading..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="never">Never</SelectItem>
            <SelectItem value="ask">Ask</SelectItem>
            <SelectItem value="always">Always</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      <Row title="Browser for Claude" description="Chrome needs the Claude extension. Vela keeps its own sign-ins, asks in its own window before it sends anything, and works on many pages at once.">
        <Select value={ai?.claude.browserApp} onValueChange={(app) => submit({ claude: { browserApp: app as BrowserApp } }, "Browser saved")} disabled={disabled}>
          <SelectTrigger className="h-8 w-36" aria-label="Browser for Claude">
            <SelectValue placeholder="Loading..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="chrome">Chrome</SelectItem>
            <SelectItem value="vela">Vela</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      {ai?.claude.browserApp === "vela" && (
        <Row title="Vela program" description={ai.claude.vela ? "The vela.exe that Luna starts." : "Vela was not found. Enter the whole path of vela.exe, the file next to vela-app.exe."}>
          <CommitInput value={ai.claude.vela} label="Vela program" disabled={disabled} onCommit={(vela) => submit({ claude: { vela } }, "Vela program saved")} />
        </Row>
      )}
      <Row title="Codex model" description="Leave empty to use the model your Codex picks.">
        {textInput("codex", "model", "Codex model", ai?.codex.model)}
      </Row>
      <Row title="Gemini model" description="Such as gemini-4-hydrogen-low. Leave empty to use the model set in Antigravity.">
        {textInput("gemini", "model", "Gemini model", ai?.gemini.model)}
      </Row>
      <Row
        title="Claude API key"
        description={status.isError ? `Could not load settings: ${(status.error as Error).message}` : `The default Claude key, used whenever an area leaves its own key blank. ${SAVED_HERE}`}
      >
        {keyForm("claude", "Claude API key", Boolean(ai?.claude.hasKey), "sk-ant-...")}
      </Row>
      <Row title="Claude model" description="The default Claude model, used whenever an area leaves its model blank.">
        <Select value={claudeModel} onValueChange={(model) => submit({ claude: { model } }, "Claude model saved")} disabled={disabled}>
          <SelectTrigger className="h-8 w-36" aria-label="Claude model">
            <SelectValue placeholder="Loading..." />
          </SelectTrigger>
          <SelectContent>
            {claudeModels.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row title="NVIDIA NIM API key" description={`The default NVIDIA NIM key, used whenever an area leaves its own key blank. ${SAVED_HERE}`}>
        {keyForm("nim", "NVIDIA NIM API key", Boolean(ai?.nim.configured), "nvapi-...")}
      </Row>
      <Row title="NVIDIA NIM base URL" description="The OpenAI-compatible endpoint NIM requests go to. Clear it to go back to https://integrate.api.nvidia.com/v1.">
        {textInput("nim", "baseUrl", "NVIDIA NIM base URL", ai?.nim.baseUrl)}
      </Row>
      <Row title="NVIDIA NIM model" description="The default NIM model, used whenever an area leaves its model blank. Clear it for the built-in default.">
        {textInput("nim", "model", "NVIDIA NIM model", ai?.nim.model)}
      </Row>
      <Row title="OmniRoute API key" description={`Optional: a local OmniRoute usually needs no key. Used whenever an area leaves its own key blank. ${SAVED_HERE}`}>
        {keyForm("omniroute", "OmniRoute API key", Boolean(ai?.omniroute.hasKey), "Optional")}
      </Row>
      <Row title="OmniRoute endpoint" description="Where OmniRoute listens. Clear it to go back to http://localhost:20128/v1.">
        {textInput("omniroute", "baseUrl", "OmniRoute endpoint", ai?.omniroute.baseUrl)}
      </Row>
      <Row title="OmniRoute model" description="The default OmniRoute model, used whenever an area leaves its model blank. Clear it for auto/coding.">
        {textInput("omniroute", "model", "OmniRoute model", ai?.omniroute.model)}
      </Row>
    </>
  );
}
