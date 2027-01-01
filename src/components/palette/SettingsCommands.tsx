import { bindingFor, formatBinding, KEYMAP, KEYMAP_CATEGORY_LABELS } from "@/lib/settings/keymap";
import { moduleById } from "@/modules/registry";
import { fuzzyRank } from "@/lib/search/fuzzy";
import { presets } from "@/lib/cards/presets";
import { privacySettings } from "@/lib/settings/privacySettings";
import { notifySettings } from "@/lib/settings/notifySettings";
import { themeSettings } from "@/lib/settings/themeSettings";
import { toast } from "sonner";
import { appUi } from "@/lib/app/appUi";
import type { TabId } from "@/components/layout/Navigation";
import { CommandItem } from "@/components/ui/command";
import {
  AppWindow,
  ArrowRight,
  Bell,
  BellOff,
  Bug,
  CandlestickChart,
  CloudSun,
  Download,
  EyeOff,
  FolderOpen,
  Gamepad2,
  Gauge,
  Keyboard,
  LayoutTemplate,
  ListTodo,
  Mail,
  Orbit,
  Package,
  Palette,
  PanelLeft,
  Power,
  Settings,
  Sparkles,
  SquareTerminal,
  Telescope,
} from "lucide-react";
import { isDesktop } from "@/lib/native/platform";
import { matchKeymapGroupSections, SETTINGS_SECTIONS, settingsSectionValue } from "@/lib/settings/settingsSections";
import { ITEM, ItemIcon, LineItem, ResultGroup } from "@/components/palette/parts";
import type { ElementType } from "react";

const PAGES: { id: TabId; keywords: string; hint: string }[] = [
  { id: "home", keywords: "pulse home dashboard overview", hint: "dashboard" },
  { id: "orbit", keywords: "orbit habits mood focus pomodoro", hint: "habits, focus" },
  { id: "tasks", keywords: "engine tasks todo list", hint: "tasks" },
  { id: "calendar", keywords: "horizon calendar events schedule agenda", hint: "calendar" },
  { id: "financials", keywords: "vault money finance budget transactions accounts", hint: "money, budgets" },
  { id: "jobs", keywords: "voyage jobs applications interviews job hunt career calls", hint: "job hunt" },
  { id: "posts", keywords: "signal posts linkedin twitter x drafts schedule views", hint: "post studio" },
  { id: "weather", keywords: "atmosphere weather forecast rain temperature air quality", hint: "forecast" },
  { id: "archive", keywords: "archive notes obsidian markdown", hint: "notes" },
];

const NAMED_PAGES: { id: TabId; value: string; icon: ElementType; title: string; hint: string; desktopOnly?: boolean }[] = [
  { id: "portal", value: "portal-web-apps-discord-instagram-linkedin-spotify-gmail-outlook-x-reddit", icon: Orbit, title: "Open The Portal", hint: "Discord, Instagram, web apps" },
  { id: "fun", value: "arcade-fun-daily-games-wordle-connections-contexto-krillion-streak-scores", icon: Gamepad2, title: "Open The Arcade", hint: "Daily games, streaks" },
  { id: "nebula", value: "nebula-coding-agent-ai-chat-deepseek-claude-code-kimi-model", icon: Sparkles, title: "Open The Nebula", hint: "coding agent", desktopOnly: true },
  { id: "mail", value: "mail-courier-email-gmail-inbox-bills-payments-job-applications-orders-deliveries-security-alerts", icon: Mail, title: "Open The Courier", hint: "bills, jobs, orders" },
  { id: "trades", value: "trades-ledger-wealthsimple-stocks-options-profit-loss-pnl-journal", icon: CandlestickChart, title: "Open The Ledger", hint: "trades, profit/loss" },
  { id: "observatory", value: "observatory-study-topics-courses-flashcards-spaced-repetition-fsrs", icon: Telescope, title: "Open The Observatory", hint: "topics, study" },
  { id: "terminal", value: "terminal-powershell-shell-command-line-console", icon: SquareTerminal, title: "Open Luna Terminal", hint: "PowerShell", desktopOnly: true },
];

/** Icons for the Settings sections, matching their headers on the Settings page. */
const SECTION_ICONS: Record<string, ElementType> = {
  shortcuts: Keyboard,
  keymap: Keyboard,
  modules: Package,
  navbar: PanelLeft,
  startup: Power,
  vault: FolderOpen,
  nebula: Sparkles,
  engine: ListTodo,
  notifications: Bell,
  orbit: Orbit,
  portal: AppWindow,
  atmosphere: CloudSun,
  mail: Mail,
  performance: Gauge,
  install: Download,
  diagnostics: Bug,
};

const shortcutLabel = (a: (typeof KEYMAP)[number]) => `${a.title} ${KEYMAP_CATEGORY_LABELS[a.category]}`;

const quickToggles = () => [
  {
    value: "toggle privacy mode blur hide amounts",
    label: "Toggle privacy mode",
    hint: privacySettings.getState() ? "On" : "Off",
    Icon: EyeOff,
    run: () => {
      const next = !privacySettings.getState();
      privacySettings.setEnabled(next);
      toast.success(`Privacy mode ${next ? "on" : "off"}`);
    },
  },
  {
    value: "toggle dnd do not disturb quiet notifications",
    label: "Toggle Do Not Disturb",
    hint: notifySettings.getState().doNotDisturb ? "On" : "Off",
    Icon: BellOff,
    run: () => {
      const next = !notifySettings.getState().doNotDisturb;
      notifySettings.setFlag("doNotDisturb", next);
      toast.success(`Do Not Disturb ${next ? "on" : "off"}`);
    },
  },
  {
    value: "switch theme toggle change orbit default appearance",
    label: "Switch theme",
    hint: themeSettings.getState().theme === "orbit" ? "Orbit" : "Default",
    Icon: Palette,
    run: () => themeSettings.setTheme(themeSettings.getState().theme === "orbit" ? "default" : "orbit"),
  },
  ...presets.getState().presets.map((p) => ({
    value: `switch layout preset ${p.name}`,
    label: `Switch to the “${p.name}” layout`,
    hint: presets.getState().active === p.id ? "Active" : "Layout preset",
    Icon: LayoutTemplate,
    run: () => presets.switchTo(p.id),
  })),
];

export function SettingsCommands({ search, text, plain, on, onNavigate, onClose }: { search: string; text: string; plain: boolean; on: (id: TabId) => boolean; onNavigate: (tab: TabId) => void; onClose: () => void }) {
  const desktop = isDesktop();
  const matchedShortcuts = plain ? fuzzyRank(text, KEYMAP, shortcutLabel).slice(0, 3) : [];
  const openSection = (id: string) => {
    appUi.setSettingsSection(id);
    onNavigate("settings");
  };
  return (
    <ResultGroup heading="Settings">
      <LineItem
        value="settings-preferences-hotkey-shortcut-vault-folder-launch-login"
        onSelect={() => onNavigate("settings")} icon={Settings} title="Open Settings" hint="hotkeys, startup, vault" />
      {search &&
        quickToggles().map(({ value, label, hint, Icon, run }) => (
          <LineItem
            key={value}
            value={value}
            onSelect={() => {
              run();
              onClose();
            }}
            icon={Icon}
            title={label}
            hint={hint}
          />
        ))}
      {/* Individual sections only once something is typed, or the list would crowd the empty bar. */}
      {search &&
        [...SETTINGS_SECTIONS, ...matchKeymapGroupSections(text)].filter((section) => (!section.desktopOnly || desktop) && (!section.module || on(section.module))).map((section) => {
          const Icon = SECTION_ICONS[section.id.split("#")[0]] ?? Settings;
          return (
            <CommandItem
              key={section.id}
              value={settingsSectionValue(section)}
              onSelect={() => openSection(section.id)}
              className={ITEM}
            >
              <ItemIcon icon={Icon} shrink />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">Settings → {section.title}</p>
                <p className="text-xs text-muted-foreground truncate">{section.hint}</p>
              </div>
              <ArrowRight className="w-4 h-4 text-muted-foreground/40 shrink-0" />
            </CommandItem>
          );
        })}
      {matchedShortcuts.map((a) => (
        <CommandItem key={a.id} value={`shortcut ${a.id} ${shortcutLabel(a)}`} onSelect={() => openSection("keymap")} className={ITEM}>
          <ItemIcon icon={Keyboard} shrink />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{a.title}</p>
            <p className="text-xs text-muted-foreground truncate">{KEYMAP_CATEGORY_LABELS[a.category]} shortcut</p>
          </div>
          <kbd className="rounded-md border px-2 py-0.5 text-[11px] text-muted-foreground font-medium tracking-wider">{formatBinding(bindingFor(a.id) ?? a.defaultKey)}</kbd>
        </CommandItem>
      ))}
      {search &&
        PAGES.filter((entry) => on(entry.id)).map(({ id, keywords, hint }) => {
          const Icon = moduleById[id].icon;
          return (
            <LineItem key={id} value={`open ${moduleById[id].label} ${keywords}`} onSelect={() => onNavigate(id)} icon={Icon} title={`Open ${moduleById[id].label}`} hint={hint} />
          );
        })}
      {NAMED_PAGES.filter((p) => on(p.id) && (desktop || !p.desktopOnly)).map(({ id, value, icon, title, hint }) => (
        <LineItem key={id} value={value} onSelect={() => onNavigate(id)} icon={icon} title={title} hint={hint} />
      ))}
    </ResultGroup>
  );
}
