import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { toast } from "sonner";
import { useAppActivity } from "@/lib/appActivity";
import { TaskbarSettingsSection } from "@/modules/taskbar/TaskbarSettingsSection";
import { FilesSettingsSection } from "@/modules/files/FilesSettingsSection";
import { ConverterSettingsSection } from "@/modules/converter/ConverterSettingsSection";
import {
  Home, Compass, ArrowDown, ArrowLeftRight, ArrowUp, Bell, Bot, Bug, CandlestickChart, ChevronDown, ClipboardCopy, CloudSun, Download, EyeOff, FolderOpen, Folders, Gauge, ImagePlus, Images, Keyboard, ListTodo, Mail, MessageCircleQuestion, Orbit, Package, Telescope, Palette, PanelLeft, PanelBottom, Power, RadioTower, Search, Settings, Sparkles, Trash2, Wallet, X } from "lucide-react";
import { orbitStore, useOrbitStore } from "@/lib/orbitStore";
import { dayDrafts, useDayDrafts } from "@/modules/orbit/draftDays";
import NebulaSettingsSection from "@/components/nebula/NebulaSettingsSection";
import ObservatoryFolderInput, {
  ObservatoryAiModel,
  ObservatoryAiProvider,
  ObservatoryAiThresholdSlider,
  ObservatoryDailyGoalInput,
  ObservatoryChatCapInput,
  ObservatoryChatStoreSelect,
  ObservatoryDeepSkyFolders,
  ObservatoryFlagSwitch,
  ObservatoryIdleInput,
  ObservatoryKeywordSortSwitch,
  ObservatoryNewPerDayInput,
  ObservatoryReminderTime,
  ObservatoryRetentionSlider,
} from "@/modules/observatory/ObservatorySettingsSection";
import InstallerSection from "@/components/views/InstallerSection";
import { Button } from "@/components/ui/button";
import { useMailStatus, useSaveMailAi, useSaveMailCache } from "@/hooks/useMail";
import { AiPlans } from "@/components/AiPlans";
import { AssistantFeatures } from "@/components/AssistantFeatures";
import { CLAUDE_MODELS, useAiStatus, useSaveAiConfig, type AiChoice, type AiConfigPatch, type AiProvider } from "@/lib/ai";
import type { BrowserRule } from "@/lib/claudeBrowser";
import { AiModelInput, AiProviderSelect, CommitInput } from "@/components/AiAreaFields";
import { Input } from "@/components/ui/input";
import { NumberInput as ThemedNumberInput } from "@/components/ui/number-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { AmbientSoundManager } from "@/modules/tasks/AmbientSound";
import { Switch } from "@/components/ui/switch";
import HotkeySettingsDialog from "@/components/HotkeySettingsDialog";
import SetupKeysDialog from "@/components/SetupKeysDialog";
import { SETUP_KEYS, getEnvStatus, type EnvStatus } from "@/lib/setup";
import { useGlobalHotkeys } from "@/hooks/useGlobalHotkey";
import { usePickVault, useVaultStatus } from "@/hooks/useVault";
import { HOTKEY_COPY, formatAccelerator, type HotkeyAction } from "@/lib/hotkey";
import { KEYMAP, KEYMAP_CATEGORY_LABELS, bindingFor, bindingFromEvent, formatBinding, searchShortcutLabel, setBinding, useKeymapOverrides, type KeymapCategory } from "@/lib/keymap";
import { findConflict } from "@/lib/keymapConflicts";
import { SEARCH_ACTION_ID } from "@/lib/keymaps/general";
import { isDesktop, openExternal } from "@/lib/platform";
import { themeSettings, useThemeSettings, type Theme } from "@/lib/themeSettings";
import { clearCalendarCache } from "@/hooks/useGoogleCalendar";
import { type BlurLevel, MAX_CACHE_MINUTES, MAX_UNLOAD_DELAY, perfSettings, usePerfSettings } from "@/lib/perfSettings";
import { privacySettings, usePrivacyMode } from "@/lib/privacySettings";
import { changelogSettings, useShowChangelog } from "@/lib/changelogSettings";
import { atmosphere, useAtmosphere } from "@/lib/atmosphereStore";
import { IMAGE_TYPES } from "@/lib/atmosphereImage";
import { BACKDROP_IMAGES, backdropSettings, useBackdropSettings, type BackdropImage } from "@/lib/backdropSettings";
import { buildDiagnosticsReport } from "@/lib/diagnostics";
import { MAX_EVENT_LEAD, notifySettings, useNotifySettings } from "@/lib/notifySettings";
import { notify } from "@/lib/notifications";
import { capacitySettings, useCapacitySettings } from "@/lib/capacitySettings";
import { MAX_MAIL_AUTO_FETCH_MINUTES, mailAutoFetchSettings, useMailAutoFetchMinutes } from "@/lib/mailAutoFetchSettings";
import { ThemedCombobox, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { homeBackdrops, secondZone, useHomeBackdrops, useSecondZone } from "@/lib/homeExtras";
import { ledgerSettings, useLedgerSettings, type ResultUnit } from "@/lib/ledgerSettings";
import { CARD_PERIODS, useVaultSettings, vaultSettings, type CardPeriod } from "@/lib/vaultSettings";
import { assistantSettings, useAssistantSettings } from "@/lib/assistantSettings";
import { AccountSizeInput } from "@/modules/trades/AccountSizeInput";
import { SKILL_MODELS, skillChoice, useSkillChoice } from "@/modules/jobs/skill";
import { ProjectFolders } from "@/modules/posts/ProjectFolders";
import { InstagramName, ReelsFolder } from "@/modules/posts/reels/ReelSetup";
import { reelSettings, useReelSettings } from "@/modules/posts/reels/settings";
import { draftCount, MAX_DRAFTS, useDraftCount } from "@/modules/posts/settings";
import { RuleNumberInput } from "@/modules/trades/RuleNumberInput";

const ZONE_OPTIONS = [
  { value: "", label: "None" },
  ...((Intl as unknown as { supportedValuesOf?(key: string): string[] }).supportedValuesOf?.("timeZone") ?? []).map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") })),
];
import { appUi, useAppUi } from "@/lib/appUi";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { TAB_INFO, tabAvailable } from "@/components/layout/Navigation";
import { ALWAYS_SHOWN, navSettings, useNavSettings } from "@/lib/navSettings";
import { installedModules, useInstalledModules } from "@/lib/installedModules";
import { buildSettingsNav } from "@/lib/settingsSections";
import { MODULE_IDS, moduleById, type TabId } from "@/modules/registry";

const SECTION_KEY = "luna-settings-section";
const NAV_OPEN_KEY = "luna-settings-nav-open";
const FLASH_MS = 1600;

const SECTION_ICONS: Record<string, React.ElementType> = {
  signal: RadioTower,
  voyage: Compass,
  shortcuts: Keyboard,
  home: Home,
  keymap: Keyboard,
  modules: Package,
  navbar: PanelLeft,
  startup: Power,
  taskbar: PanelBottom,
  files: Folders,
  converter: ArrowLeftRight,
  ai: Bot,
  vault: FolderOpen,
  nebula: Sparkles,
  engine: ListTodo,
  notifications: Bell,
  orbit: Orbit,
  ledger: CandlestickChart,
  observatory: Telescope,
  mail: Mail,
  atmosphere: CloudSun,
  theme: Palette,
  backgrounds: Images,
  privacy: EyeOff,
  performance: Gauge,
  install: Download,
  diagnostics: Bug,
};

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered; the choice still applies.
  }
}

function readNavOpen(): string[] {
  try {
    const ids: unknown = JSON.parse(readStored(NAV_OPEN_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

const SearchContext = createContext<{ query: string; report: (id: string, match: boolean) => void; active: string; flash: string | null; still: boolean }>({
  query: "",
  report: () => {},
  active: "",
  flash: null,
  still: true,
});

const NAV_EXPAND = { duration: 0.2, ease: "easeOut" } as const;
const SECTION_ENTER: Keyframe[] = [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }];

function matchesQuery(query: string, ...texts: (string | null | undefined)[]): boolean {
  if (!query) return true;
  return texts.some((t) => t?.toLowerCase().includes(query));
}

function Section({ id, icon: Icon, title, children }: { id: string; icon: React.ElementType; title: string; children: React.ReactNode }) {
  const { query, report, active, flash, still } = useContext(SearchContext);
  const sectionRef = useRef<HTMLElement>(null);
  const [match, setMatch] = useState(true);
  const searching = query.length > 0;
  const hidden = searching ? !match : active.split("#")[0] !== id;

  useEffect(() => {
    const el = sectionRef.current;
    if (!hidden && !still && typeof el?.animate === "function") el.animate(SECTION_ENTER, { duration: 220, easing: "ease-out" });
  }, [hidden, active, still]);

  useLayoutEffect(() => {
    const next = matchesQuery(query, title, sectionRef.current?.textContent);
    setMatch(next);
    report(id, next);
  }, [query, title, id, report]);

  return (
    <section
      ref={sectionRef}
      hidden={hidden}
      data-settings-section={id}
      data-flash={flash === id || undefined}
      className="glass-card p-6 scroll-mt-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        <Icon className="w-4 h-4 text-primary" />
        {title}
      </h3>
      <div className="divide-y divide-white/[0.06] pt-4">{children}</div>
    </section>
  );
}

function CopyDiagnosticsButton() {
  const [busy, setBusy] = useState(false);

  const copy = async () => {
    setBusy(true);
    try {
      await navigator.clipboard.writeText(await buildDiagnosticsReport());
      toast.success("Diagnostics copied");
    } catch (err) {
      toast.error("Could not copy diagnostics", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="outline" size="sm" onClick={copy} disabled={busy}>
      <ClipboardCopy className="w-4 h-4" />
      Copy diagnostics
    </Button>
  );
}

function Row({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  const { query } = useContext(SearchContext);
  // Inside a matching section, rows that don't match fade back so the hit stands out.
  const dim = !matchesQuery(query, title, description);
  return (
    <div
      data-search-dim={dim || undefined}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0 transition-opacity ${dim ? "opacity-40" : ""}`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{description}</p>}
      </div>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
    </div>
  );
}

function HomeBackdropsSwitch() {
  return <Switch checked={useHomeBackdrops()} onCheckedChange={homeBackdrops.set} aria-label="Section backdrops" />;
}

/** Settings → Navigation: each page's place, group and visibility in the sidebar. */
function NavigationSettings() {
  const nav = useNavSettings();
  useInstalledModules();
  const groups = [
    { bottom: false, label: "Top of the sidebar" },
    { bottom: true, label: "Pinned to the bottom" },
  ];
  return (
    <>
      {groups.map(({ bottom, label }) => {
        const ids = nav.order.filter((id) => tabAvailable(id) && nav.bottom.includes(id) === bottom);
        return (
          <div key={label} className="py-3 first:pt-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-1">{label}</p>
            {ids.length === 0 && <p className="text-xs text-muted-foreground py-2">No pages here.</p>}
            {ids.map((id, i) => {
              const tab = TAB_INFO[id];
              const hidden = nav.hidden.includes(id);
              return (
                <Row
                  key={id}
                  title={tab.label}
                  description={id === ALWAYS_SHOWN ? "Always shown, so this page stays reachable." : hidden ? "Hidden from the sidebar." : "Shown in the sidebar."}
                >
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => navSettings.move(id, -1)} aria-label={`Move ${tab.label} up`}>
                    <ArrowUp className="w-4 h-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={i === ids.length - 1} onClick={() => navSettings.move(id, 1)} aria-label={`Move ${tab.label} down`}>
                    <ArrowDown className="w-4 h-4" />
                  </Button>
                  <Select value={bottom ? "bottom" : "top"} onValueChange={(v) => navSettings.setBottom(id, v === "bottom")}>
                    <SelectTrigger className="h-8 w-[6.5rem] text-xs" aria-label={`${tab.label} position`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="top" className="text-xs">Top</SelectItem>
                      <SelectItem value="bottom" className="text-xs">Bottom</SelectItem>
                    </SelectContent>
                  </Select>
                  <Switch
                    checked={!hidden}
                    disabled={id === ALWAYS_SHOWN}
                    onCheckedChange={(on) => navSettings.setHidden(id, !on)}
                    aria-label={`Show ${tab.label}`}
                  />
                </Row>
              );
            })}
          </div>
        );
      })}
      <Row title="Reset navigation" description="Back to the default order, with every page shown.">
        <Button variant="outline" size="sm" onClick={navSettings.reset}>
          Reset
        </Button>
      </Row>
    </>
  );
}

/** Settings → Packages: install or uninstall each section. Uninstalling keeps its data. */
function ModuleSettings() {
  const { uninstalled } = useInstalledModules();
  const desktop = isDesktop();
  return (
    <>
      {MODULE_IDS.map((id) => {
        const { label, description, icon: Icon, core, desktopOnly } = moduleById[id];
        const installed = !uninstalled.includes(id);
        const note = desktopOnly && !desktop ? " Needs the desktop app." : "";
        return (
          <Row
            key={id}
            title={label}
            description={`${description}${note}${core ? " Built in." : installed ? "" : " Not installed. Your data is kept."}`}
          >
            <Icon className="w-4 h-4 text-muted-foreground" aria-hidden />
            {core ? null : installed ? (
              <Button variant="outline" size="sm" onClick={() => installedModules.uninstall(id)} aria-label={`Uninstall ${label}`}>
                Uninstall
              </Button>
            ) : (
              <Button size="sm" onClick={() => installedModules.install(id)} aria-label={`Install ${label}`}>
                Install
              </Button>
            )}
          </Row>
        );
      })}
    </>
  );
}

function Combo({ children, error }: { children: React.ReactNode; error?: boolean }) {
  return (
    <kbd
      className={`inline-flex items-center rounded-md border px-2 py-1 text-xs font-medium ${
        error ? "border-red-500/30 bg-red-500/10 text-red-400" : "border-white/10 bg-white/5 text-muted-foreground"
      }`}
    >
      {children}
    </kbd>
  );
}

/**
 * Picks, previews and removes a background image. The file is checked and
 * stored by `onChoose`; failures show as a toast and keep the current
 * background. Removing the user's image goes back to the default.
 */
function ImagePicker({
  imageUrl,
  custom,
  onChoose,
  onClear,
}: {
  imageUrl: string | null;
  custom: boolean;
  onChoose: (file: File) => Promise<void>;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await onChoose(file);
    } catch (err) {
      toast.error("Could not use that image", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="flex items-center gap-2">
      {imageUrl && (
        <span
          aria-hidden="true"
          className="h-8 w-14 rounded-md border border-white/10 bg-cover bg-center"
          style={{ backgroundImage: `url("${imageUrl}")` }}
        />
      )}
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={(e) => choose(e.target.files?.[0])}
      />
      <Button variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
        <ImagePlus className="w-4 h-4 mr-1.5" />
        {busy ? "Saving…" : custom ? "Change" : "Choose image"}
      </Button>
      {custom && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={onClear} aria-label="Remove background image and use the default">
          <Trash2 className="w-4 h-4" />
        </Button>
      )}
    </div>
  );
}

/**
 * A 0–100% amount, such as how much a background image is blurred. Moves
 * freely while dragging and commits once on release, since each blur is a
 * canvas pass over the whole image.
 */
function PercentSlider({ value, label, onCommit }: { value: number; label: string; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  return (
    <div className="flex items-center gap-3">
      <Slider
        className="w-40"
        min={0}
        max={100}
        step={1}
        value={[shown]}
        onValueChange={([v]) => setDraft(v)}
        onValueCommit={([v]) => {
          onCommit(v);
          setDraft(null);
        }}
        aria-label={label}
      />
      <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{shown}%</span>
    </div>
  );
}

const BACKDROP_LABELS: Record<BackdropImage, string> = {
  home: "The Pulse (Home)",
  settings: "Settings",
  horizon: "The Horizon",
  engine: "The Engine",
  orbit: "The Orbit",
  portal: "The Portal",
  archive: "The Archive (Home box)",
  observatory: "The Observatory",
};

function ThemeSettings() {
  const { theme, fluxLines } = useThemeSettings();
  return (
    <>
      <Row title="Theme" description="Default is black and white with glass cards and an animated Flux Lines background. Orbit keeps the original colours and the per-page backgrounds.">
        <Select value={theme} onValueChange={(v) => themeSettings.setTheme(v as Theme)}>
          <SelectTrigger className="h-8 w-52" aria-label="Theme">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Default</SelectItem>
            <SelectItem value="orbit">Orbit</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      {theme === "default" && (
        <Row title="Flux Lines background" description="The animated lines behind every page in the Default theme. Turn off for a plain black background. Still backdrops freezes it to one frame.">
          <Switch checked={fluxLines} onCheckedChange={themeSettings.setFluxLines} aria-label="Flux Lines background" />
        </Row>
      )}
    </>
  );
}

/** Picks a page, then its background image, blurs and opacity. */
function BackgroundsSettings() {
  const all = useBackdropSettings();
  const [page, setPage] = useState<BackdropImage>("horizon");
  const c = all[page];
  return (
    <>
      <Row title="Page" description="The page whose background the settings below change.">
        <Select value={page} onValueChange={(v) => setPage(v as BackdropImage)}>
          <SelectTrigger className="h-8 w-52" aria-label="Page to change the background of">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BACKDROP_IMAGES.map((i) => (
              <SelectItem key={i} value={i}>
                {BACKDROP_LABELS[i]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row
        title="Background image"
        description="Shown behind the page and its box on the Home tab. Choose a PNG or JPEG of your own (stored on this device only), or remove yours to go back to the default."
      >
        <ImagePicker
          imageUrl={c.customUrl}
          custom={!!c.customUrl}
          onChoose={(file) => backdropSettings.setImage(page, file)}
          onClear={() => backdropSettings.clearImage(page)}
        />
      </Row>
      {page !== "archive" && (
        <Row title="Page blur" description="How much the image is blurred behind the page, from sharp (0%) to heavily frosted (100%).">
          <PercentSlider key={`${page}-page`} value={c.pageBlur} label="Page blur" onCommit={(v) => backdropSettings.setAmount(page, "pageBlur", v)} />
        </Row>
      )}
      <Row title="Home box blur" description="How much the image is blurred behind the page's box on the Home tab.">
        <PercentSlider key={`${page}-card`} value={c.cardBlur} label="Home box blur" onCommit={(v) => backdropSettings.setAmount(page, "cardBlur", v)} />
      </Row>
      <Row title="Image opacity" description="How strongly the image shows, behind both the page and its Home box. Lower lets the page's own colour through.">
        <PercentSlider key={`${page}-opacity`} value={c.opacity} label="Image opacity" onCommit={(v) => backdropSettings.setAmount(page, "opacity", v)} />
      </Row>
      <Row title="Reset" description="Puts this page's blurs and opacity back to their defaults. Keeps your image.">
        <Button variant="outline" size="sm" onClick={() => backdropSettings.resetAmounts(page)}>
          Reset
        </Button>
      </Row>
    </>
  );
}

/**
 * A whole number typed freely and saved (clamped by the store) on blur or
 * Enter, so a half-typed number is not cut short.
 */
function NumberInput({
  value,
  min,
  max,
  unit,
  label,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  unit: string;
  label: string;
  onCommit: (draft: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) onCommit(draft);
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-2">
      <ThemedNumberInput
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-8 w-24 text-right"
        aria-label={label}
      />
      <span className="text-xs text-muted-foreground">{unit}</span>
    </div>
  );
}

function EventLeadInput({
  value,
  disabled,
  onCommit = notifySettings.setEventLead,
  label = "Minutes before an event to remind",
}: {
  value: number;
  disabled: boolean;
  onCommit?: (value: string) => void;
  label?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) onCommit(draft);
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-2">
      <ThemedNumberInput
        inputMode="numeric"
        min={0}
        max={MAX_EVENT_LEAD}
        step={1}
        disabled={disabled}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-8 w-24 text-right"
        aria-label={label}
      />
      <span className="text-xs text-muted-foreground">minutes</span>
    </div>
  );
}

function TestNotificationButton() {
  const [sending, setSending] = useState(false);
  const send = () => {
    setSending(true);
    notify({ title: "Luna", body: "Notifications are working." }, true)
      .then((shown) => {
        if (!shown) toast.error("Notifications are blocked. Allow them for Luna in your system settings.");
      })
      .finally(() => setSending(false));
  };
  return (
    <Button variant="outline" size="sm" disabled={sending} onClick={send}>
      Send test
    </Button>
  );
}

function SetupKeysRow() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<EnvStatus | null>(null);
  useEffect(() => {
    getEnvStatus().then(setStatus, () => {});
  }, []);
  const missing = status ? SETUP_KEYS.filter(({ key }) => !status[key]).map(({ label }) => label) : [];
  return (
    <Row
      title="Local API keys"
      description={
        !status
          ? "Google keys for the calendar and mail, Plaid keys for bank sync."
          : missing.length
            ? `Missing: ${missing.join(", ")}. The calendar and mail need the Google keys; bank sync needs the Plaid keys.`
            : "Google and Plaid keys are saved on this device."
      }
    >
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Enter keys
      </Button>
      <SetupKeysDialog open={open} status={status} onOpenChange={setOpen} onSaved={setStatus} />
    </Row>
  );
}

function SearchCombo() {
  useKeymapOverrides();
  return <Combo>{searchShortcutLabel()}</Combo>;
}

function KeymapSettings() {
  const overrides = useKeymapOverrides();
  const [recording, setRecording] = useState<string | null>(null);
  const { query, active } = useContext(SearchContext);
  const only = !query && active.startsWith("keymap#") ? active.split("#")[1] : null;

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === "Escape") return setRecording(null);
      const binding = bindingFromEvent(e);
      if (!binding) return;
      setBinding(recording, binding);
      setRecording(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recording]);

  const keymap = isDesktop() ? KEYMAP.filter((a) => a.id !== SEARCH_ACTION_ID) : KEYMAP;
  const groups = (Object.keys(KEYMAP_CATEGORY_LABELS) as KeymapCategory[])
    .map((category) => ({ category, actions: keymap.filter((a) => a.category === category) }))
    .filter((g) => g.actions.length > 0 && (!only || g.category === only));

  if (groups.length === 0) return <p className="text-sm text-muted-foreground">No in-app shortcuts yet.</p>;

  return (
    <>
      {groups.map(({ category, actions }) => (
        <div key={category} data-settings-anchor={category} className="space-y-3 pt-3 first:pt-0 scroll-mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{KEYMAP_CATEGORY_LABELS[category]}</p>
          {actions.map((action) => {
            const binding = bindingFor(action.id) ?? action.defaultKey;
            const clash = findConflict(keymap, action, binding, bindingFor);
            const overridden = action.id in overrides;
            return (
              <Row key={action.id} title={action.title} description={clash ? `Also used by “${clash.title}”.` : ""}>
                <Button variant="outline" size="sm" onClick={() => setRecording(recording === action.id ? null : action.id)}>
                  {recording === action.id ? "Press a key… (Esc to cancel)" : formatBinding(binding)}
                </Button>
                {overridden && (
                  <Button variant="ghost" size="sm" onClick={() => setBinding(action.id, null)}>
                    Reset
                  </Button>
                )}
              </Row>
            );
          })}
        </div>
      ))}
      {!only && Object.keys(overrides).length > 0 && (
        <div className="pt-3">
          <Button variant="outline" size="sm" onClick={() => Object.keys(overrides).forEach((id) => setBinding(id, null))}>
            Reset all
          </Button>
        </div>
      )}
    </>
  );
}

function KeyForm({ label, saved, placeholder, disabled, onSave, onRemove }: { label: string; saved: boolean; placeholder: string; disabled: boolean; onSave: (key: string, clear: () => void) => void; onRemove: () => void }) {
  const [key, setKey] = useState("");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(key.trim(), () => setKey(""));
      }}
    >
      <Input type="password" autoComplete="off" className="h-8 w-44" aria-label={label} placeholder={saved ? "Key saved" : placeholder} value={key} onChange={(e) => setKey(e.target.value)} disabled={disabled} />
      <Button type="submit" size="sm" disabled={disabled || !key.trim()}>
        Save
      </Button>
      {saved && (
        <Button type="button" size="sm" variant="outline" onClick={onRemove} disabled={disabled}>
          Remove
        </Button>
      )}
    </form>
  );
}

const SAVED_HERE = "Saved to .env.local on this computer and never shown again.";

function AiSettings() {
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
            checked={Boolean(ai?.claude.subscription)}
            onCheckedChange={(subscription) => submit({ claude: { subscription } }, subscription ? "Claude runs on your subscription" : "Claude subscription turned off")}
            disabled={disabled}
            aria-label="Use my Claude subscription"
          />
        }
      />
      <Row
        title="Claude may use the browser"
        description="In every chat that runs on Claude Code, through Chrome with the Claude extension. Ask shows Allow and Deny in the chat, and again before each click, entry or upload. The Signal's Run today and reels always use Chrome."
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

function CourierAiSettings() {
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

export default function SettingsPage() {
  const desktop = isDesktop();
  const hotkeys = useGlobalHotkeys();
  const [editing, setEditing] = useState<HotkeyAction>("toggle");
  const [dialogOpen, setDialogOpen] = useState(false);
  const perf = usePerfSettings();
  const privacyMode = usePrivacyMode();
  const zone = useSecondZone();
  const showChangelog = useShowChangelog();
  const sky = useAtmosphere();
  const orbit = useOrbitStore();
  const draftDays = useDayDrafts().on;
  const notifications = useNotifySettings();
  const capacity = useCapacitySettings();
  const ledger = useLedgerSettings();
  const vault = useVaultSettings();
  const assistant = useAssistantSettings();
  const drafts = useDraftCount();
  const reels = useReelSettings();
  const skill = useSkillChoice();
  const { uninstalled } = useInstalledModules();
  const has = (id: TabId) => !uninstalled.includes(id);

  const vaultStatus = useVaultStatus();
  const pickVault = usePickVault();
  const chooseVault = () =>
    pickVault.mutate(undefined, {
      onSuccess: (status) => {
        if (status) toast.success("Vault connected", { description: status.path ?? undefined });
      },
      onError: (err) => toast.error("Could not use that folder", { description: err.message }),
    });

  const editHotkey = (action: HotkeyAction) => {
    setEditing(action);
    setDialogOpen(true);
  };

  const vaultPath = vaultStatus.data?.path ?? null;
  const vaultError = vaultStatus.data?.error;

  // ── Search ──
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const [sectionMatches, setSectionMatches] = useState<Record<string, boolean>>({});
  const report = useCallback((id: string, match: boolean) => {
    setSectionMatches((m) => (m[id] === match ? m : { ...m, [id]: match }));
  }, []);
  const nav = useMemo(() => buildSettingsNav({ desktop, has: (id) => !uninstalled.includes(id) }), [desktop, uninstalled]);
  const known = useCallback((id: string) => nav.some((e) => e.id === id || e.children.some((c) => c.id === id)), [nav]);
  const [stored, setStored] = useState(() => readStored(SECTION_KEY));
  const active = stored && known(stored) ? stored : (nav[0]?.id ?? "");
  const [navOpen, setNavOpen] = useState(readNavOpen);
  const { still } = useAppActivity();
  const [flash, setFlash] = useState<string | null>(null);
  const searchContext = useMemo(() => ({ query, report, active, flash, still }), [query, report, active, flash, still]);
  const expandNav = useCallback((id: string, open: boolean) =>
    setNavOpen((ids) => {
      if (ids.includes(id) === open) return ids;
      const next = open ? [...ids, id] : ids.filter((x) => x !== id);
      writeStored(NAV_OPEN_KEY, JSON.stringify(next));
      return next;
    }),
    [],
  );
  const choose = useCallback((id: string) => {
    setStored(id);
    writeStored(SECTION_KEY, id);
    const parent = id.split("#")[0];
    if (parent !== id) expandNav(parent, true);
  }, [expandNav]);
  const noMatches = query.length > 0 && !Object.values(sectionMatches).some(Boolean);
  const searchRef = useRef<HTMLInputElement>(null);

  // Ctrl/Cmd+F finds a setting, since the webview has no find bar of its own.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const jumpTarget = useAppUi((s) => s.settingsSection);
  useEffect(() => {
    if (!jumpTarget) return;
    appUi.setSettingsSection(null);
    setSearch("");
    const id = known(jumpTarget) ? jumpTarget : jumpTarget.split("#")[0];
    if (!known(id)) return;
    choose(id);
    setFlash(id.split("#")[0]);
  }, [jumpTarget, choose, known]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flash]);

  const jumpToFirstMatch = () => {
    document
      .querySelector<HTMLElement>("[data-settings-section]:not([hidden])")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <SearchContext.Provider value={searchContext}>
      <div className="max-w-5xl space-y-4">
        <header className="flex items-center gap-3 px-1">
          <Settings className="w-6 h-6 text-primary" />
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Settings</h2>
            <p className="text-sm text-muted-foreground">
              {desktop
                ? "Hotkeys, startup, your vault folder, The Nebula, and installing updates."
                : "Global hotkeys, launch at login, the vault folder, and updates are handled in the desktop app."}
            </p>
          </div>
        </header>

        <div className="glass-card flex items-center gap-2 px-3 py-2">
          <Search className="w-4 h-4 text-muted-foreground/60 shrink-0" />
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") jumpToFirstMatch();
              if (e.key === "Escape" && search) {
                e.stopPropagation();
                setSearch("");
              }
            }}
            placeholder="Search settings…"
            aria-label="Search settings"
            className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground/50"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {noMatches && (
          <p className="text-sm text-muted-foreground px-1 py-6 text-center">
            No settings match “{search.trim()}”.
          </p>
        )}

        <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <nav aria-label="Settings sections" className="md:sticky md:top-4 md:max-h-[calc(100vh-2rem)] md:w-52 md:shrink-0 md:overflow-y-auto md:overscroll-auto">
          <ul className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-x-visible md:pb-0">
            {nav.map((entry) => {
              const Icon = SECTION_ICONS[entry.id] ?? Settings;
              const open = navOpen.includes(entry.id) || active.startsWith(`${entry.id}#`);
              const dim = query.length > 0 && sectionMatches[entry.id] === false;
              const childrenId = `settings-nav-${entry.id}`;
              return (
                <li key={entry.id} className={`flex shrink-0 items-center gap-1 md:block ${dim ? "opacity-40" : ""}`}>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => choose(entry.id)}
                      aria-current={active === entry.id ? "page" : undefined}
                      className={`flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${active === entry.id ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-primary" />
                      {entry.title}
                    </button>
                    {entry.children.length > 0 && (
                      <button
                        type="button"
                        onClick={() => expandNav(entry.id, !open)}
                        aria-expanded={open}
                        aria-controls={childrenId}
                        aria-label={`${entry.title} sub sections`}
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                      >
                        <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />
                      </button>
                    )}
                  </div>
                  <AnimatePresence initial={false}>
                  {open && entry.children.length > 0 && (
                    <m.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={still ? { duration: 0 } : NAV_EXPAND}
                      className="overflow-hidden md:ml-5"
                    >
                    <ul id={childrenId} className="flex gap-1 p-1 md:flex-col md:pr-0">
                      {entry.children.map((child) => (
                        <li key={child.id}>
                          <button
                            type="button"
                            onClick={() => choose(child.id)}
                            aria-current={active === child.id ? "page" : undefined}
                            className={`w-full whitespace-nowrap rounded-md px-2.5 py-1 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${active === child.id ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                          >
                            {child.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                    </m.div>
                  )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="min-w-0 flex-1 space-y-4">
        <Section id="shortcuts" icon={Keyboard} title="Keyboard shortcuts">
          {(["toggle", "palette", "home", "dnd", "command", "convertSelection", "convertClipboard"] as const).map((action) => {
            const status = hotkeys.statuses?.[action];
            if (!status) return null;
            return (
              <Row key={action} title={HOTKEY_COPY[action].title} description={HOTKEY_COPY[action].description}>
                <Combo error={Boolean(status.error)}>
                  {status.error ? "not registered" : status.accelerator ? formatAccelerator(status.accelerator) : "not set"}
                </Combo>
                <Button variant="outline" size="sm" onClick={() => editHotkey(action)}>
                  Change
                </Button>
              </Row>
            );
          })}
          {!desktop && (
            <Row title="Open search bar" description="Opens or closes the search bar over any page while Luna is focused. Change it under In-app shortcuts → General.">
              <SearchCombo />
            </Row>
          )}
        </Section>

        <Section id="keymap" icon={Keyboard} title="In-app shortcuts">
          <KeymapSettings />
        </Section>

        <Section id="home" icon={Home} title="The Pulse">
          <Row title="Section backdrops" description="Home cards show their section's own picture and colours. Off gives every card the same dark gray glass.">
            <HomeBackdropsSwitch />
          </Row>
        </Section>

        <Section id="modules" icon={Package} title="Packages">
          <ModuleSettings />
        </Section>

        <Section id="navbar" icon={PanelLeft} title="Navigation">
          <NavigationSettings />
        </Section>

        {hotkeys.launchAtLogin !== null && (
          <Section id="startup" icon={Power} title="Startup">
            <Row
              title="Launch at login"
              description="Starts hidden in the tray so the hotkeys work right after you sign in. Closing the window keeps Luna in the tray; use Quit in the tray to exit."
            >
              <Switch checked={hotkeys.launchAtLogin} onCheckedChange={hotkeys.setLaunchAtLogin} />
            </Row>
            <SetupKeysRow />
          </Section>
        )}

        {desktop && (
          <Section id="taskbar" icon={PanelBottom} title="Taskbar">
            <TaskbarSettingsSection Row={Row} />
          </Section>
        )}

        {desktop && (
          <Section id="files" icon={Folders} title="Files">
            <FilesSettingsSection Row={Row} />
          </Section>
        )}

        {desktop && (
          <Section id="converter" icon={ArrowLeftRight} title="Converter">
            <ConverterSettingsSection Row={Row} />
          </Section>
        )}

        <Section id="ai" icon={Bot} title="AI">
          <AiSettings />
        </Section>

        <Section id="assistant" icon={MessageCircleQuestion} title="The assistant">
          <Row title="AI provider" description="Sorts what you log, answers questions about your life, writes your evening draft, prepares calls and drafts posts. The notes, trades, mail subjects and events a request needs are sent to this provider. None keeps these on simple rules.">
            <AiProviderSelect value={assistant.aiProvider} onChange={(aiProvider) => assistantSettings.set({ aiProvider, aiModel: "" })} label="Assistant AI provider" />
          </Row>
          <Row title="AI model" description="Leave empty to use the provider's default model from the AI section.">
            <AiModelInput provider={assistant.aiProvider} value={assistant.aiModel} onCommit={(aiModel) => assistantSettings.set({ aiModel })} label="Assistant AI model" />
          </Row>
          <AssistantFeatures Row={Row} desktop={desktop} />
        </Section>

        {desktop && (has("archive") || has("observatory")) && (
          <Section id="vault" icon={FolderOpen} title="Vault">
            <Row
              title="Obsidian vault folder"
              description={vaultError && vaultPath ? `Unavailable: ${vaultPath}` : vaultPath ?? "No folder chosen yet."}
            >
              <Button variant="outline" size="sm" disabled={pickVault.isPending} onClick={chooseVault}>
                {vaultPath ? "Change folder" : "Choose folder"}
              </Button>
            </Row>
          </Section>
        )}

        {desktop && has("nebula") && (
          <Section id="nebula" icon={Sparkles} title="The Nebula">
            <div className="py-3 first:pt-0 last:pb-0">
              <NebulaSettingsSection />
            </div>
          </Section>
        )}

        {has("tasks") && (
          <Section id="engine" icon={ListTodo} title="The Engine">
            <Row
              title="Work day starts"
              description="Free time for the Fits today? bar counts from here, or from now once the day has started."
            >
              <TimeField
                value={capacity.dayStart}
                aria-label="Work day starts"
                onChange={(v) => {
                  if (!capacitySettings.setTime("dayStart", v)) toast.error("The work day has to start before it ends.");
                }}
                className="w-32 px-2"
              />
            </Row>
            <Row
              title="Work day ends"
              description="Free time stops here. Timed events in the Google calendar picked in The Horizon are taken out of it."
            >
              <TimeField
                value={capacity.dayEnd}
                aria-label="Work day ends"
                onChange={(v) => {
                  if (!capacitySettings.setTime("dayEnd", v)) toast.error("The work day has to end after it starts.");
                }}
                className="w-32 px-2"
              />
            </Row>
            <Row
              title="Schedule today button"
              description="Adds a button to the Fits today? bar that blocks time in your Google calendar for today's estimated tasks, in the free slots of the work day. Nothing is added until you press it."
            >
              <Switch checked={capacity.autoSchedule} onCheckedChange={capacitySettings.setAutoSchedule} />
            </Row>
            <Row
              title="Focus sounds"
              description="Pick a sound under the Pomodoro timer and it plays while a focus phase runs. Brown, pink and white noise and rain are built in; add your own loops here (a café recording, music), up to 20 MB each, kept on this device."
            >
              <AmbientSoundManager />
            </Row>
          </Section>
        )}

        <Section id="notifications" icon={Bell} title="Notifications">
          <Row title="Notification sounds" description="Play a chime when a notification arrives.">
            <Switch checked={notifications.sounds} onCheckedChange={(on) => notifySettings.setFlag("sounds", on)} />
          </Row>
          {Object.entries({ task: "Task due", remind: "Task reminders", event: "Calendar and Pulse", habit: "Habit reminders", pomodoro: "Focus timer", portal: "Portal messages", review: "Reviews", other: "Other notifications" }).map(([kind, label]) => (
            <Row key={kind} title={label + " sound"} description="Enable sound for this notification category.">
              <Switch disabled={!notifications.sounds} checked={notifications.soundKinds[kind] !== false} onCheckedChange={(on) => notifySettings.setSoundKind(kind, on)} />
            </Row>
          ))}
          <Row
            title="Do Not Disturb"
            description="Silences every notification below while it is on, without changing their switches."
          >
            <Switch checked={notifications.doNotDisturb} onCheckedChange={(on) => notifySettings.setFlag("doNotDisturb", on)} />
          </Row>
          <Row
            title="Scheduled Do Not Disturb"
            description="Also silences every notification each day between these times, such as 10 PM to 7 AM. Reminders held meanwhile show once it ends."
          >
            <Switch checked={notifications.dndSchedule} onCheckedChange={(on) => notifySettings.setFlag("dndSchedule", on)} />
          </Row>
          {notifications.dndSchedule && (
            <>
              <Row title="Quiet from" description="When the scheduled Do Not Disturb starts.">
                <TimeField value={notifications.dndFrom} aria-label="Quiet from" onChange={(v) => notifySettings.setDndTime("dndFrom", v)} className="w-32 px-2" />
              </Row>
              <Row title="Quiet until" description="When it ends. Earlier than the start runs past midnight.">
                <TimeField value={notifications.dndTo} aria-label="Quiet until" onChange={(v) => notifySettings.setDndTime("dndTo", v)} className="w-32 px-2" />
              </Row>
            </>
          )}
          <Row
            title="What's new after updates"
            description="Opens the changelog for the new version the first time you launch after an update. Off by default."
          >
            <Switch checked={showChangelog} onCheckedChange={changelogSettings.setEnabled} />
          </Row>
          <Row title="Task due times" description="When an open task reaches its end time, including each repeat.">
            <Switch checked={notifications.tasks} onCheckedChange={(on) => notifySettings.setFlag("tasks", on)} />
          </Row>
          <Row title="Task reminders" description="A heads-up before an open task is due, ahead of its due-time notification. Held while Do Not Disturb is on and shown once it is off, if the task is still due.">
            <Switch checked={notifications.taskReminders} onCheckedChange={(on) => notifySettings.setFlag("taskReminders", on)} />
          </Row>
          <Row
            title="Remind tasks"
            description="From the start of the day a task is due (untimed tasks too), or a set number of minutes before its end time."
          >
            <Select
              value={notifications.taskReminderWhen}
              onValueChange={(v) => notifySettings.setTaskReminderWhen(v as "dayStart" | "before")}
              disabled={!notifications.taskReminders}
            >
              <SelectTrigger className="h-8 w-44" aria-label="When to remind about tasks">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dayStart">At the start of the day</SelectItem>
                <SelectItem value="before">Minutes before</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          {notifications.taskReminderWhen === "before" && (
            <Row title="Remind before tasks" description={`How many minutes before a task's end time. 1 to ${MAX_EVENT_LEAD} (a day).`}>
              <EventLeadInput
                value={notifications.taskLead}
                disabled={!notifications.taskReminders}
                onCommit={notifySettings.setTaskLead}
                label="Minutes before a task to remind"
              />
            </Row>
          )}
          <Row
            title="Show task reminders"
            description="Once per task and day, or again each time Luna launches while the reminder still applies."
          >
            <Select
              value={notifications.taskReminderRepeat}
              onValueChange={(v) => notifySettings.setTaskReminderRepeat(v as "once" | "everyLaunch")}
              disabled={!notifications.taskReminders}
            >
              <SelectTrigger className="h-8 w-44" aria-label="How often task reminders show">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="once">On one launch</SelectItem>
                <SelectItem value="everyLaunch">On every launch</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row
            title="Calendar reminders"
            description="Before each timed event in the Google calendar picked in The Horizon. All-day events get no reminder."
          >
            <Switch checked={notifications.calendar} onCheckedChange={(on) => notifySettings.setFlag("calendar", on)} />
          </Row>
          <Row
            title="Pulse reminders"
            description="For an event with a location, remind 10 minutes before it is time to leave, with the leave-by time and drive, worked out from your current location (OpenStreetMap). When the drive cannot be timed, the default below is used."
          >
            <Switch
              checked={notifications.pulse}
              disabled={!notifications.calendar}
              onCheckedChange={(on) => notifySettings.setFlag("pulse", on)}
            />
          </Row>
          <Row
            title="Remind before events"
            description={`Default minutes before an event its reminder shows. 0 reminds as it starts. Up to ${MAX_EVENT_LEAD} (a day).`}
          >
            <EventLeadInput value={notifications.eventLead} disabled={!notifications.calendar} />
          </Row>
          <Row title="Pomodoro" description="When a focus session or a break runs out.">
            <Switch checked={notifications.pomodoro} onCheckedChange={(on) => notifySettings.setFlag("pomodoro", on)} />
          </Row>
          <Row
            title="Portal messages"
            description="When a Portal app's unread count goes up while Luna is not focused. Turn it off for one app by right-clicking its tab. Only apps that are loaded can report."
          >
            <Switch checked={notifications.portal} onCheckedChange={(on) => notifySettings.setFlag("portal", on)} />
          </Row>
          <Row
            title="Orbit reviews"
            description="When a weekly, monthly or yearly review is ready (6 PM on its last day), or the next time the app opens if you have not opened it yet. Once per review, with an Open button; reviews ready together share one toast. Also covers the day that is ready to write up."
          >
            <Switch checked={notifications.reviews} onCheckedChange={(on) => notifySettings.setFlag("reviews", on)} />
          </Row>
          <Row title="Severe weather alerts" description="When Environment Canada issues a warning, watch or advisory for your Atmosphere location. Once a day per alert.">
            <Switch checked={notifications.weatherAlerts} onCheckedChange={(on) => notifySettings.setFlag("weatherAlerts", on)} />
          </Row>
          <Row title="Budget alerts" description="When a category reaches 80% of its monthly budget in The Vault, and again when it is used up. Once each per month.">
            <Switch checked={notifications.budgetAlerts} onCheckedChange={(on) => notifySettings.setFlag("budgetAlerts", on)} />
          </Row>
          <Row title="Bill reminders" description="The day before and on the day a bill found in your mail is due, until you log or dismiss it in The Vault. Also a credit card payment, from three days before its due day.">
            <Switch checked={notifications.billReminders} onCheckedChange={(on) => notifySettings.setFlag("billReminders", on)} />
          </Row>
          <Row title="Wishlist prices" description="When a price on your wishlist in The Vault falls to your target, or below every price seen since you added the item.">
            <Switch checked={notifications.wishlistAlerts} onCheckedChange={(on) => notifySettings.setFlag("wishlistAlerts", on)} />
          </Row>
          <Row title="Job follow-up reminders" description="When a job application or interview found in your mail has had no reply for a week, shown when you open The Courier.">
            <Switch checked={notifications.jobFollowUps} onCheckedChange={(on) => notifySettings.setFlag("jobFollowUps", on)} />
          </Row>
          <Row
            title="Habit reminders"
            description="When a habit is not ticked by the reminder time set on it (the bell in The Orbit's habit manager), up to its count a day, an hour apart."
          >
            <Switch checked={notifications.habitReminders} onCheckedChange={(on) => notifySettings.setFlag("habitReminders", on)} />
          </Row>
          <Row
            title="Remind habits on every startup"
            description="Also each time Luna launches, for every habit past its reminder time and not ticked yet, even after its count for the day."
          >
            <Switch
              checked={notifications.habitReminderStartup}
              disabled={!notifications.habitReminders}
              onCheckedChange={(on) => notifySettings.setFlag("habitReminderStartup", on)}
            />
          </Row>
          <Row title="Test" description="Shows a notification now, even with Do Not Disturb on. The first one asks for permission.">
            <TestNotificationButton />
          </Row>
        </Section>

        {has("orbit") && (
          <Section id="orbit" icon={Orbit} title="The Orbit">
            <Row
              title="Auto-export reviews"
              description="Writes each weekly, monthly and yearly review to Reviews/Weekly, Reviews/Monthly and Reviews/Yearly in your vault once it is ready (Sunday, the month's last day and December 31, from 6 PM), or the next time the app opens. Never overwrites a note that is already there, and leaves out the reflection, which you can add by exporting again from The Orbit."
            >
              <Switch checked={orbit.autoExport} onCheckedChange={orbitStore.setAutoExport} />
            </Row>
            <Row
              title="Auto-save daily note"
              description="Anything left unsaved in the Today card is written to that day's note at midnight, or the next time the app opens. Unsaved entries are kept on this device either way."
            >
              <Switch checked={orbit.autoSaveDaily} onCheckedChange={orbitStore.setAutoSaveDaily} />
            </Row>
            <Row
              title="Draft my day"
              description="From 8 PM, and the next morning for a day you missed, The Orbit offers a draft of the daily note from your commits, trades, calendar, tasks, focus and screen time. Nothing is written until you accept it. With an assistant picked in Settings, those facts are sent to it to write the text."
            >
              <Switch checked={draftDays} onCheckedChange={dayDrafts.setOn} />
            </Row>
            <Row title="Second time zone" description="Shows the time in another city next to the date on the Home clock.">
              <ThemedCombobox
                aria-label="Second time zone"
                className="w-56"
                value={zone}
                onChange={secondZone.set}
                placeholder="None"
                searchPlaceholder="Search cities…"
                options={ZONE_OPTIONS}
              />
            </Row>
          </Section>
        )}

        {has("financials") && (
          <Section id="financials" icon={Wallet} title="The Vault">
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
          </Section>
        )}

        {has("jobs") && (
          <Section id="voyage" icon={Compass} title="The Voyage">
            <Row title="Job folder" description="The ai-job-application folder on this computer. The Voyage runs its commands and shows its tracker. Blank uses ai-job-application in your Documents.">
              <CommitInput value={skill.dir} onCommit={(dir) => skillChoice.set({ dir: dir.replace(/^"|"$/g, "") })} label="Job folder" placeholder="Documents\ai-job-application" />
            </Row>
            <Row title="Claude model" description="Writes the answers in The Voyage's chat on your Claude plan. Emails move applications by rules, without a model.">
              <ThemedSelect aria-label="Claude model for The Voyage" className="w-40" value={skill.model} options={SKILL_MODELS} onChange={(model) => skillChoice.set({ model })} />
            </Row>
          </Section>
        )}

        {has("posts") && (
          <Section id="signal" icon={RadioTower} title="The Signal">
            <Row title="Drafts at a time" description="How many posts or reel ideas the Draft button writes, up to 10.">
              <NumberInput value={drafts} min={1} max={MAX_DRAFTS} unit="posts" label="Drafts at a time" onCommit={draftCount.set} />
            </Row>
            <Row title="Project folders" description="Run today may read the Markdown files in them, such as a changelog or results, and change nothing. For WSL, paste the \\wsl.localhost path.">
              <ProjectFolders />
            </Row>
            <Row title="Reels folder" description="Every video in it becomes a card on the Instagram side, with its cover. Finished reels are saved there.">
              <ReelsFolder />
            </Row>
            <Row title="Instagram name" description="Sync reads the public page of this account: views, likes, comments and captions.">
              <InstagramName />
            </Row>
            <Row title="Let Claude film and render" description="Making a reel lets Claude run programs and change files on this computer without asking each time. It cannot post, push or open web pages while it does.">
              <Switch aria-label="Let Claude film and render" checked={reels.film} onCheckedChange={(film) => reelSettings.set({ film })} />
            </Row>
          </Section>
        )}

        {has("trades") && (
          <Section id="ledger" icon={CandlestickChart} title="The Ledger">
            <Row title="Show results in" description="Dollars, or R: profit and loss divided by the risk you planned, |entry - stop| x quantity from the journal stop. Trades without a stop are left out of R figures.">
              <ThemedSelect
                aria-label="Show results in"
                className="w-32"
                value={ledger.unit}
                onChange={(v) => ledgerSettings.setUnit(v as ResultUnit)}
                options={[
                  { value: "dollars", label: "Dollars" },
                  { value: "r", label: "R" },
                ]}
              />
            </Row>
            <Row title="Account size" description="Used for risk per trade as a percent of your account and for the benchmark comparison in the Ledger stats, in the currency the Ledger shows. Leave blank to unset.">
              <AccountSizeInput value={ledger.accountSize} onChange={ledgerSettings.setAccountSize} />
            </Row>
            <Row title="Trading rules check" description="Warns when an option trade breaks the limits below. Shares are not checked. It reads your fill emails, so it can only warn after a trade is filled.">
              <Switch aria-label="Trading rules check" checked={ledger.rules.on} onCheckedChange={(on) => ledgerSettings.setRules({ on })} />
            </Row>
            <Row title="Option trades a day" description="How many option positions you may open in a New York trading day. Adding to an open position is the same trade. Default 2.">
              <RuleNumberInput label="Option trades a day" unit="a day" max={99} disabled={!ledger.rules.on} value={ledger.rules.maxTrades} onCommit={(maxTrades) => ledgerSettings.setRules({ maxTrades })} />
            </Row>
            <Row title="Stop after losses" description="Warns about a new option trade once this many were closed at a loss that day. Default 1.">
              <RuleNumberInput label="Stop after losses" unit="a day" max={99} disabled={!ledger.rules.on} value={ledger.rules.maxLosses} onCommit={(maxLosses) => ledgerSettings.setRules({ maxLosses })} />
            </Row>
            <Row title="Risk per option trade" description="The most of your account size, counted in US dollars, that one option position may put at risk. Not checked until the account size above is set. Default 1%.">
              <RuleNumberInput label="Risk per option trade" unit="%" max={100} disabled={!ledger.rules.on} value={ledger.rules.riskPct} onCommit={(riskPct) => ledgerSettings.setRules({ riskPct })} />
            </Row>
            <Row title="Stop distance" description="How far an option may fall from your entry price before you sell. Risk is what the contracts cost times this. Default 20%.">
              <RuleNumberInput label="Stop distance" unit="%" max={100} disabled={!ledger.rules.on} value={ledger.rules.stopPct} onCommit={(stopPct) => ledgerSettings.setRules({ stopPct })} />
            </Row>
            <Row title="Last entry time" description="Warns about option trades opened after this New York time. Clear it for no limit. Default 11:00 AM.">
              <TimeField value={ledger.rules.lastEntry ?? ""} aria-label="Last entry time" placeholder="No limit" disabled={!ledger.rules.on} onChange={(lastEntry) => ledgerSettings.setRules({ lastEntry })} className="w-32 px-2" />
              <Button size="sm" variant="outline" aria-label="Clear last entry time" disabled={!ledger.rules.on || ledger.rules.lastEntry === null} onClick={() => ledgerSettings.setRules({ lastEntry: null })}>
                Clear
              </Button>
            </Row>
            <Row title="AI provider" description="Used for AI feedback on a trade and the journal analysis in the Ledger stats. Trade details and journal notes are sent to this provider only when you click one of those buttons. None turns them off. Default None.">
              <AiProviderSelect value={ledger.aiProvider} onChange={ledgerSettings.setAiProvider} label="Ledger AI provider" />
            </Row>
            <Row title="AI model" description="Blank uses the provider's default model from the AI section.">
              <AiModelInput provider={ledger.aiProvider} value={ledger.aiModel} onCommit={ledgerSettings.setAiModel} label="Ledger AI model" />
            </Row>
          </Section>
        )}

        {has("observatory") && (
          <Section id="observatory" icon={Telescope} title="The Observatory">
            <Row title="Vault folder" description="The folder in your vault where topics are kept.">
              <ObservatoryFolderInput />
            </Row>
            <Row title="FSRS target retention" description="How likely you should be to remember a card when it comes due. Higher means more frequent reviews. Default 90%.">
              <ObservatoryRetentionSlider />
            </Row>
            <Row title="New cards per day per topic" description="How many questions you have not seen before each topic adds to the review queue per day. Default 10.">
              <ObservatoryNewPerDayInput />
            </Row>
            <Row title="Daily goal" description="Observations (a subtopic summary and its questions) to finish each day for the goal ring. Days roll over at 4 AM. Default 3.">
              <ObservatoryDailyGoalInput />
            </Row>
            <Row title="AI provider" description="Which AI the Observatory's AI features use. While None, they stay off and nothing is ever sent anywhere. Default None.">
              <ObservatoryAiProvider />
            </Row>
            <Row title="AI model" description="Blank uses the provider's default model from the AI section.">
              <ObservatoryAiModel />
            </Row>
            <Row title="Sort PDFs with AI" description="Ask the AI which topic a dropped PDF belongs to when the keywords cannot tell. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="aiSort" label="Sort PDFs with AI" needsAi />
            </Row>
            <Row title="AI confidence threshold" description="How sure the AI must be before a PDF is filed without asking. Below it, the drop asks where it goes. Default 75%.">
              <ObservatoryAiThresholdSlider />
            </Row>
            <Row title="Draft subtopics and questions with AI" description="Suggest subtopic summaries and practice questions for you to review. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="aiDraft" label="Draft subtopics and questions with AI" needsAi />
            </Row>
            <Row title="Read slides and unclear pages with AI" description="Send slide decks and pages the local reader cannot make out to the AI. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="aiExtract" label="Read slides and unclear pages with AI" needsAi />
            </Row>
            <Row title="Ask the AI as soon as I box a region" description="In the reader, dragging a box over a page sends it to the AI at once. While off, the AI panel waits for your question. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="aiCaptureAsk" label="Ask the AI as soon as I box a region" needsAi />
            </Row>
            <Row title="Ask about every topic" description="A full-page chat opened from the Observatory home that answers from all your topics. Each question sends a map of your files, short extracts from the pages that match the AI's searches, then the text or images of the pages it picks. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="aiAskAll" label="Ask about every topic" needsAi />
            </Row>
            <Row title="Ask about a topic" description="An AI tab on each topic that answers from its PDFs and subtopic notes. Each question sends a map of them, short extracts from the pages that match the AI's searches, then the text or images of the pages it picks. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="aiAskCourse" label="Ask about a topic" needsAi />
            </Row>
            <Row title="Keep a topic map" description="While it answers, the AI writes a short overview of each file it read to _map.md in the topic's folder. Later chats read that first instead of searching everything again. Needs a provider. Default on.">
              <ObservatoryFlagSwitch flag="aiTopicMap" label="Keep a topic map" needsAi />
            </Row>
            <Row title="Save AI chats in" description="Where the AI tab keeps its chats. Your Obsidian vault needs a connected vault. Default: the vault when one is connected, else app storage. Chats already saved stay where they are.">
              <ObservatoryChatStoreSelect />
            </Row>
            <Row title="Ask about the open PDF" description="In the reader, type a question without boxing a region and the AI answers from the open PDF. Each question sends a map of its chapters and page headings, then the text or images of the few pages the AI picks. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="aiAskResource" label="Ask about the open PDF" needsAi />
            </Row>
            <Row title="Deep Sky: suggest from my projects" description="Suggest things to learn from the projects in the folders below. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="deepSkyProjects" label="Deep Sky: suggest from my projects" needsAi />
            </Row>
            <Row title="Saved AI chats" description="How many reader chats are kept and reopened with their PDF, counted across every topic. The oldest go first, sooner if their images are large. Default 5.">
              <ObservatoryChatCapInput />
            </Row>
            <Row title="Deep Sky project folders" description="Vault folders to look at, separated by commas.">
              <ObservatoryDeepSkyFolders />
            </Row>
            <Row title="Deep Sky: random ideas" description="Suggest random topics worth exploring. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="deepSkyRandom" label="Deep Sky: random ideas" needsAi />
            </Row>
            <Row title="Deep Sky on Home" description="Fill the Home widget with Deep Sky cards after the topic cards. Needs a provider. Default off.">
              <ObservatoryFlagSwitch flag="deepSkyFillHome" label="Deep Sky cards fill the Home widget" needsAi />
            </Row>
            <Row title="Sort PDFs by keywords" description="File a dropped PDF straight into the topic whose code or keywords it mentions. When off, every drop asks where it goes. Default on.">
              <ObservatoryKeywordSortSwitch />
            </Row>
            <Row title="Auto start focus: open a subtopic" description="Start the Pomodoro on a subtopic when you open it in the priority map. Default on.">
              <ObservatoryFlagSwitch flag="focusOnTopic" label="Auto start focus when opening a subtopic" />
            </Row>
            <Row title="Auto start focus: open a resource" description="Start the Pomodoro when you open a PDF in the reader. Default on.">
              <ObservatoryFlagSwitch flag="focusOnResource" label="Auto start focus when opening a resource" />
            </Row>
            <Row title="Auto start focus: first answer" description="Start the Pomodoro when you answer the first question of a review. Default on.">
              <ObservatoryFlagSwitch flag="focusOnAnswer" label="Auto start focus on the first answer" />
            </Row>
            <Row title="Ask before starting focus" description={'Show "Start focus on …?" first. When off, focus starts at once with an Undo toast. Default on.'}>
              <ObservatoryFlagSwitch flag="focusAsk" label="Ask before starting focus" />
            </Row>
            <Row title="Auto stop focus" description="Pause focus the Observatory started when you leave, close what started it, or stop studying. A Pomodoro you started yourself is never touched. Default on.">
              <ObservatoryFlagSwitch flag="focusAutoStop" label="Auto stop focus" />
            </Row>
            <Row title="Idle timeout" description="Minutes without study activity before auto stop pauses focus. Default 5.">
              <ObservatoryIdleInput />
            </Row>
            <Row title="Review reminder" description="A notification when cards are due, once a day at the time below. Follows Do Not Disturb. Default off.">
              <ObservatoryFlagSwitch flag="reminder" label="Review reminder" />
            </Row>
            <Row title="Reminder time" description="When the review reminder fires. Default 7:00 PM.">
              <ObservatoryReminderTime />
            </Row>
          </Section>
        )}

        {has("mail") && (
          <Section id="mail" icon={Mail} title="The Courier">
            <CourierAiSettings />
          </Section>
        )}

        {has("weather") && (
          <Section id="atmosphere" icon={CloudSun} title="The Atmosphere">
            <Row
              title="Weather effects"
              description="Clouds, rain, snow, fog and lightning over the Living Sky, following the current conditions."
            >
              <Switch checked={sky.weatherEffects} onCheckedChange={atmosphere.setWeatherEffects} />
            </Row>
            <Row
              title="Aurora"
              description="Northern lights over a pine treeline, bending toward your cursor. Brightest at night, faint by day. Works with weather effects: clouds and rain pass in front of it."
            >
              <Switch checked={sky.aurora} onCheckedChange={atmosphere.setAurora} />
            </Row>
            <Row
              title="Update location on launch"
              description="Once at the start of every launch, picks the nearest Environment Canada location to where you are. Your position is read once, not stored or sent anywhere. Needs Windows location services; if it cannot be found, your chosen location stays."
            >
              <Switch checked={sky.autoLocate} onCheckedChange={atmosphere.setAutoLocate} />
            </Row>
            <Row
              title="Background image"
              description="Shown behind the page and the Home box, under frosted glass, with the sky's tint and effects drawn over it. A misty forest lake by default; choose a PNG or JPEG of your own (stored on this device only), or remove yours to go back to the default."
            >
              <ImagePicker imageUrl={sky.imageUrl} custom={sky.customImage} onChoose={atmosphere.setImage} onClear={atmosphere.clearImage} />
            </Row>
            {sky.imageUrl && (
              <Row
                title="Image blur"
                description="How much the glass blurs the background image, from sharp (0%) to heavily frosted (100%)."
              >
                <PercentSlider value={sky.imageBlur} label="Image blur" onCommit={atmosphere.setImageBlur} />
              </Row>
            )}
          </Section>
        )}

        <Section id="theme" icon={Palette} title="Theme">
          <ThemeSettings />
        </Section>

        <Section id="backgrounds" icon={Images} title="Backgrounds">
          <BackgroundsSettings />
        </Section>

        <Section id="privacy" icon={EyeOff} title="Privacy">
          <Row
            title="Privacy mode"
            description="Blurs money amounts in The Vault, The Orbit, the Home page and search, and the names and previews of Archive notes until you open one. Handy when sharing your screen."
          >
            <Switch checked={privacyMode} onCheckedChange={privacySettings.setEnabled} />
          </Row>
        </Section>

        <Section id="performance" icon={Gauge} title="Performance">
          <Row
            title="Performance mode"
            description="Turns the four switches below, from Load views on demand to Still backdrops, on or off together and sets Blur to Off or back to Full. It shows as on only while all four are on and Blur is Off; change any of them on its own to fine-tune. The Nebula, Terminal and Portal keep running in the background as usual."
          >
            <Switch checked={perf.performanceMode} onCheckedChange={perfSettings.setPerformanceMode} />
          </Row>
          <Row
            title="Load views on demand"
            description="Pulse, Engine, Horizon, Vault, Atmosphere, Archive and Settings load the first time you open them. Off fetches the three you open most in the background after startup."
          >
            <Switch checked={perf.lazyViews} onCheckedChange={(on) => perfSettings.setSwitch("lazyViews", on)} />
          </Row>
          <Row
            title="Free cached data sooner"
            description="Data no page is using is dropped after the time below instead of five minutes. A page reopened within that time shows its data at once; later it loads again."
          >
            <Switch checked={perf.freeCache} onCheckedChange={(on) => perfSettings.setSwitch("freeCache", on)} />
          </Row>
          {perf.freeCache && (
            <Row
              title="Free cached data after"
              description={`How long unused data is kept before it is freed, from 1 to ${MAX_CACHE_MINUTES} minutes.`}
            >
              <NumberInput
                value={perf.cacheMinutes}
                min={1}
                max={MAX_CACHE_MINUTES}
                unit="minutes"
                label="Cached data lifetime in minutes"
                onCommit={perfSettings.setCacheMinutes}
              />
            </Row>
          )}
          <Row
            title="Reduce transitions"
            description="Page transitions and animations jump straight to their end state. Loading spinners, switches and sliders keep moving. Backdrops have their own switch."
          >
            <Switch checked={perf.reduceTransitions} onCheckedChange={(on) => perfSettings.setSwitch("reduceTransitions", on)} />
          </Row>
          <Row
            title="Still backdrops"
            description="The backdrops behind every page (stars, aurora, rain, nebula, sparkles) hold one frame instead of animating, which also takes the load off the GPU. Nothing running in the Nebula, Terminal or Portal is affected."
          >
            <Switch checked={perf.stillBackdrops} onCheckedChange={(on) => perfSettings.setSwitch("stillBackdrops", on)} />
          </Row>
          {!perf.stillBackdrops && (
            <Row
              title="Backdrop frame rate"
              description="Half draws the animated backdrops at half their usual frame rate, which roughly halves the work they take. The motion looks a little less smooth."
            >
              <Select value={String(perf.backdropFrameScale)} onValueChange={perfSettings.setBackdropFrameScale}>
                <SelectTrigger className="h-8 w-28" aria-label="Backdrop frame rate">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Full</SelectItem>
                  <SelectItem value="0.5">Half</SelectItem>
                </SelectContent>
              </Select>
            </Row>
          )}
          <Row
            title="Blur"
            description="The frosted-glass blur behind panels, menus and dialogs. Reduced keeps the glass with a much smaller blur; Off replaces it with solid panels, which takes a large share of the drawing work off the GPU."
          >
            <Select value={perf.blur} onValueChange={(v) => perfSettings.setBlur(v as BlurLevel)}>
              <SelectTrigger className="h-8 w-28" aria-label="Blur">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="full">Full</SelectItem>
                <SelectItem value="reduced">Reduced</SelectItem>
                <SelectItem value="off">Off</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row
            title="Refresh in the background"
            description="Weather and the calendar events used for reminders keep refreshing while the window is hidden or minimised. Off pauses that until you return; reminders you set still arrive on time."
          >
            <Switch checked={perf.backgroundRefresh} onCheckedChange={(on) => perfSettings.setSwitch("backgroundRefresh", on)} />
          </Row>
          <Row
            title="Cache calendar events"
            description="Keeps the last Google Calendar events fetched on this device, so The Horizon, Home and reminders show them at once on launch while fresh ones load in the background. Off deletes the saved copy."
          >
            <Switch
              checked={perf.cacheCalendar}
              onCheckedChange={(on) => {
                perfSettings.setSwitch("cacheCalendar", on);
                if (!on) clearCalendarCache();
              }}
            />
          </Row>
          <Row
            title="Still button borders"
            description="The light circling the border of buttons in the default theme holds still, so buttons on screen stop asking the GPU for a new frame. Still backdrops stops it too."
          >
            <Switch checked={perf.stillButtons} onCheckedChange={(on) => perfSettings.setSwitch("stillButtons", on)} />
          </Row>
          <Row
            title="No card glow"
            description="Cards in the default theme stop lighting up around the cursor, so moving the mouse over them no longer redraws them."
          >
            <Switch checked={perf.noCardGlow} onCheckedChange={(on) => perfSettings.setSwitch("noCardGlow", on)} />
          </Row>
          <Row
            title="Smooth scrolling"
            description="The mouse wheel eases each scroll to its stop instead of moving in steps. Off by default: the native scroll answers the wheel at once. Off while your system asks for reduced motion."
          >
            <Switch checked={perf.smoothScroll} onCheckedChange={(on) => perfSettings.setSwitch("smoothScroll", on)} />
          </Row>
          {desktop && (
            <Row
              title="Unload the log box when closed"
              description="The box window is closed each time you dismiss it instead of staying loaded out of sight, which frees its memory. It takes a moment longer to open."
            >
              <Switch checked={perf.unloadCommandBox} onCheckedChange={(on) => perfSettings.setSwitch("unloadCommandBox", on)} />
            </Row>
          )}
          {desktop && (
            <Row
              title="Portal unload delay"
              description={`How long a Portal app with "Keep loaded in background" turned off (right-click its tab), or an Arcade game, can stay hidden before it is closed to free memory. 0 closes it as soon as you switch away. Up to ${MAX_UNLOAD_DELAY} seconds.`}
            >
              <NumberInput
                value={perf.unloadDelay}
                min={0}
                max={MAX_UNLOAD_DELAY}
                unit="seconds"
                label="Unload delay in seconds"
                onCommit={perfSettings.setUnloadDelay}
              />
            </Row>
          )}
        </Section>

        {desktop && (
          <Section id="install" icon={Download} title="Install & update">
            <div className="py-3 first:pt-0 last:pb-0">
              <InstallerSection />
            </div>
          </Section>
        )}

        <Section id="diagnostics" icon={Bug} title="Diagnostics">
          <Row
            title="Error report"
            description={
              desktop
                ? "Unhandled errors and failed saves are logged to diagnostics.log in the app's log folder, without the content of your tasks or transactions. Copies the latest entries with the app version, for a bug report."
                : "Unhandled errors and failed saves from this session, without the content of your tasks or transactions. Copies them with the app version, for a bug report."
            }
          >
            <CopyDiagnosticsButton />
          </Row>
        </Section>
        </div>
        </div>

        {hotkeys.statuses && (
          <HotkeySettingsDialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            action={editing}
            status={hotkeys.statuses[editing]}
            setAccelerator={hotkeys.setAccelerator}
            pause={hotkeys.pause}
          />
        )}
      </div>
    </SearchContext.Provider>
  );
}
