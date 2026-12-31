import { GlideEffect } from "@/components/crystal/GlideEffect";
import { NebulaIconButton } from "@/components/nebula/NebulaTip";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Coins, Download, Folder, Gauge, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { nebula } from "@/hooks/useHarness";
import { useShortcut } from "@/hooks/useShortcut";
import { useCreateNote } from "@/hooks/useVault";
import { chatNotePath, chatToMarkdown } from "@/lib/harness/chatExport";
import { harness } from "@/lib/harness/store";
import { formatTokens, totalOf } from "@/lib/harness/tokenLedger";
import { EFFORTS, MODES, TIERS, type ChatMessage, type ChatMeta, type ContextUsage, type Effort, type Ledger, type Tier } from "@/lib/harness/types";
import NebulaThemeControls from "./NebulaThemeControls";
import NebulaTip from "./NebulaTip";
import TokenPanel from "./TokenPanel";

interface Props {
  chat: ChatMeta;
  messages: ChatMessage[];
  projectPath: string;
  projectName: string;
  running: boolean;
  chatTokens: Ledger;
  projectTokens: Ledger;
  allTime: Ledger;
  /** Context window fill after the chat's latest model step. */
  context: ContextUsage | null;
  claudeModel: string;
  /** The Medium fallback chain, from the configured model ids. */
  mediumChain: string;
}

/** How full the model's context window is, as a chip with a fill bar. */
function ContextMeter({ context }: { context: ContextUsage | null }) {
  const pct = context?.size ? Math.min(100, (context.used / context.size) * 100) : null;
  const tone = pct === null ? "bg-white/40" : pct >= 90 ? "bg-red-400" : pct >= 70 ? "bg-amber-400" : "bg-[var(--nebula-c)]";
  const detail = !context
    ? "No model step has run in this chat yet."
    : `${context.model}: ${context.used.toLocaleString()} tokens in context${context.size ? ` of ${context.size.toLocaleString()} (${pct!.toFixed(1)}%)` : " (window size unknown)"}.`;
  return (
    <NebulaTip label="Context window" hint={detail} side="bottom">
      <span className="nebula-chip cursor-default" role="meter" aria-label="Context window used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct === null ? undefined : Math.round(pct)}>
        <Gauge className="h-3.5 w-3.5" />
        <span className="text-white/50">Context</span>
        <span className="relative h-1.5 w-12 overflow-hidden rounded-full bg-white/10" aria-hidden>
          <span className={`absolute inset-0 rounded-full transition-[clip-path] duration-300 ${tone}`} style={{ clipPath: `inset(0 ${Math.max(0, 100 - (pct ?? 0))}% 0 0 round 9999px)` }} />
        </span>
        <span className="tabular-nums">
          {context ? <AnimatedNumber value={context.used} format={(n) => formatTokens(Math.round(n))} /> : "—"}
          {context?.size ? <span className="text-white/50"> / {formatTokens(context.size)}</span> : null}
        </span>
      </span>
    </NebulaTip>
  );
}

/** Folder, model tier, effort, mode, context, tokens, and the look popover for one chat. */
export default function NebulaToolbar({ chat, messages, projectPath, projectName, running, chatTokens, projectTokens, allTime, context, claudeModel, mediumChain }: Props) {
  // A chat with no usage yet (e.g. just opened from its folder) shows what the project has used.
  const showProject = Object.keys(chatTokens).length === 0;
  const total = totalOf(showProject ? projectTokens : chatTokens);

  const setTier = (tier: Tier) => {
    if (!harness.setChatOptions(chat.id, { tier })) return;
  };
  const setEffort = (effort: Effort) => {
    if (harness.setChatOptions(chat.id, { effort }) && chat.tier === "high") nebula.restartClaude(chat.id);
  };
  useShortcut("nebula.cycleEffort", () => setEffort(EFFORTS[(EFFORTS.findIndex((e) => e.id === chat.effort) + 1) % EFFORTS.length].id), !running);
  const create = useCreateNote();
  const saveToVault = () =>
    create.mutate(
      { path: chatNotePath(chat, projectName), content: chatToMarkdown({ chat, messages, projectName, projectPath }), overwrite: true },
      {
        onSuccess: (res) => toast.success(res.created ? "Chat saved to vault" : "Chat updated in vault", { description: res.path }),
        onError: (err) => toast.error("Could not save the chat", { description: err.message }),
      },
    );
  useShortcut("nebula.cycleMode", () => void nebula.setMode(chat.id, MODES[(MODES.findIndex((m) => m.id === chat.mode) + 1) % MODES.length].id));

  return (
    <div className="nebula-panel flex flex-wrap items-center gap-2 px-3 py-2">
      <NebulaTip label={projectName} hint={projectPath} side="bottom">
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-white/60">
          <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--nebula-a)]" />
          <span className="max-w-[16rem] truncate">{projectPath}</span>
        </div>
      </NebulaTip>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <GlideEffect className="nebula-segmented" role="radiogroup" aria-label="Model tier" itemSelector="button">
          {TIERS.map((tier) => (
            <NebulaTip
              key={tier.id}
              label={running ? "Wait for the turn to finish" : tier.label}
              hint={running ? undefined : tier.id === "high" ? `Claude Code (${claudeModel})` : tier.id === "medium" ? mediumChain : tier.hint}
              side="bottom"
            >
              <button
                type="button"
                role="radio"
                aria-checked={chat.tier === tier.id}
                disabled={running}
                data-active={chat.tier === tier.id || undefined}
                onClick={() => setTier(tier.id)}
              >
                {tier.label}
              </button>
            </NebulaTip>
          ))}
        </GlideEffect>

        <Select value={chat.effort} onValueChange={(v) => setEffort(v as Effort)} disabled={running}>
          <SelectTrigger className="h-8 w-[8.5rem] text-xs" aria-label="Thinking effort">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EFFORTS.map((e) => (
              <SelectItem key={e.id} value={e.id} className="text-xs">
                Effort: {e.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={chat.mode} onValueChange={(v) => void nebula.setMode(chat.id, v as ChatMeta["mode"])}>
          <SelectTrigger className="h-8 w-[7.5rem] text-xs" aria-label="Permission mode">
            <span className="flex items-center gap-1.5">
              {chat.mode === "auto" && (
                <NebulaTip label="Runs tools without asking" side="bottom">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                </NebulaTip>
              )}
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            {MODES.map((m) => (
              <SelectItem key={m.id} value={m.id} className="text-xs">
                <span className="font-medium">{m.label}</span>
                <span className="ml-2 text-muted-foreground">{m.hint}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <ContextMeter context={context} />

        <Popover>
          <NebulaTip label={showProject ? `Tokens used in ${projectName}` : "Tokens used in this chat"} hint="Click for the breakdown" side="bottom">
            <PopoverTrigger className="nebula-chip" aria-label={showProject ? "Project token usage" : "Chat token usage"}>
              <Coins className="h-3.5 w-3.5" />
              <span className="text-white/50">{showProject ? "Project" : "Chat"}</span>
              <span className="tabular-nums">
                {total.estimated ? "≈" : ""}
                <AnimatedNumber value={total.input + total.output} format={(n) => formatTokens(Math.round(n))} />
              </span>
            </PopoverTrigger>
          </NebulaTip>
          <PopoverContent
            align="end"
            collisionPadding={12}
            className="w-max min-w-80 max-w-[min(36rem,var(--radix-popover-content-available-width))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain"
          >
            <TokenPanel chatTokens={chatTokens} projectTokens={projectTokens} projectName={projectName} allTime={allTime} />
          </PopoverContent>
        </Popover>

        <NebulaIconButton
          icon={Download}
          label="Save chat to vault"
          hint={messages.length === 0 ? undefined : chatNotePath(chat, projectName)}
          disabled={messages.length === 0}
          spinning={create.isPending}
          onClick={saveToVault}
        />

        <Popover>
          <PopoverTrigger className="nebula-chip" aria-label="Nebula look">
            <Settings2 className="h-3.5 w-3.5" />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72">
            <NebulaThemeControls />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
