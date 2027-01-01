import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { useAppActivity } from "@/lib/app/appActivity";
import { TaskbarSettingsSection } from "@/modules/taskbar/TaskbarSettingsSection";
import { FilesSettingsSection } from "@/modules/files/FilesSettingsSection";
import { ConverterSettingsSection } from "@/modules/converter/ConverterSettingsSection";
import {
  ArrowLeftRight,
  Bell,
  Bot,
  Bug,
  CandlestickChart,
  ChevronDown,
  CloudSun,
  Compass,
  Database,
  Download,
  EyeOff,
  FolderOpen,
  Folders,
  Gauge,
  Home,
  Images,
  Keyboard,
  ListTodo,
  Mail,
  MessageCircleQuestion,
  Orbit,
  Package,
  Palette,
  PanelBottom,
  PanelLeft,
  Power,
  RadioTower,
  Search,
  Settings,
  Sparkles,
  Telescope,
  Wallet,
  X,
} from "lucide-react";
import NebulaSettingsSection from "@/components/nebula/NebulaSettingsSection";
import InstallerSection from "@/components/views/InstallerSection";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import HotkeySettingsDialog from "@/components/HotkeySettingsDialog";
import { useGlobalHotkeys } from "@/hooks/useGlobalHotkey";
import type { HotkeyAction } from "@/lib/native/hotkey";
import { pressed } from "@/lib/settings/keymap";
import { AppearanceSettings } from "@/components/views/settings/AppearanceSettings";
import { DataSettings } from "@/components/views/settings/DataSettings";
import { PresetSettings } from "@/components/views/settings/PresetSettings";
import { KeymapSettings } from "@/components/views/settings/KeymapSettings";
import { Row, SearchContext, Section } from "@/components/views/settings/rows";
import { isDesktop } from "@/lib/native/platform";
import { privacySettings, usePrivacyMode } from "@/lib/settings/privacySettings";
import { homeBackdrops, useHomeBackdrops } from "@/lib/settings/homeExtras";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { useInstalledModules } from "@/lib/settings/installedModules";
import { buildSettingsNav } from "@/lib/settings/settingsSections";
import type { TabId } from "@/modules/registry";
import { readText, writeText } from "@/lib/data/stored";
import { ShortcutSettings } from "@/components/views/settings/ShortcutSettings";
import { NavigationSettings } from "@/components/views/settings/NavigationSettings";
import { ModuleSettings } from "@/components/views/settings/ModuleSettings";
import { StartupSettings } from "@/components/views/settings/StartupSettings";
import { AiSettings } from "@/components/views/settings/AiSettings";
import { AssistantSettings } from "@/components/views/settings/AssistantSettings";
import { VaultFolderSettings } from "@/components/views/settings/VaultFolderSettings";
import { EngineSettings } from "@/components/views/settings/EngineSettings";
import { HintSettings } from "@/components/views/settings/HintSettings";
import { NotificationSettings } from "@/components/views/settings/NotificationSettings";
import { OrbitSettings } from "@/components/views/settings/OrbitSettings";
import { FinancialsSettings } from "@/components/views/settings/FinancialsSettings";
import { VoyageSettings } from "@/components/views/settings/VoyageSettings";
import { SignalSettings } from "@/components/views/settings/SignalSettings";
import { LedgerSettings } from "@/components/views/settings/LedgerSettings";
import { ObservatorySettings } from "@/components/views/settings/ObservatorySettings";
import { CourierSettings } from "@/components/views/settings/CourierSettings";
import { AtmosphereSettings } from "@/components/views/settings/AtmosphereSettings";
import { BackgroundsSettings } from "@/components/views/settings/BackgroundsSettings";
import { PerformanceSettings } from "@/components/views/settings/PerformanceSettings";
import { DiagnosticsSettings } from "@/components/views/settings/DiagnosticsSettings";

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
  data: Database,
  diagnostics: Bug,
};

function readNavOpen(): string[] {
  try {
    const ids: unknown = JSON.parse(readText(NAV_OPEN_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

const NAV_EXPAND = { duration: 0.2, ease: "easeOut" } as const;

function HomeBackdropsSwitch() {
  return <Switch checked={useHomeBackdrops()} onCheckedChange={homeBackdrops.set} aria-label="Section backdrops" />;
}

export default function SettingsPage() {
  const desktop = isDesktop();
  const hotkeys = useGlobalHotkeys();
  const [editing, setEditing] = useState<HotkeyAction>("toggle");
  const [dialogOpen, setDialogOpen] = useState(false);
  const privacyMode = usePrivacyMode();
  const { uninstalled } = useInstalledModules();
  const has = (id: TabId) => !uninstalled.includes(id);
  const editHotkey = (action: HotkeyAction) => {
    setEditing(action);
    setDialogOpen(true);
  };

  // ── Search ──
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const [sectionMatches, setSectionMatches] = useState<Record<string, boolean>>({});
  const report = useCallback((id: string, match: boolean) => {
    setSectionMatches((m) => (m[id] === match ? m : { ...m, [id]: match }));
  }, []);
  const nav = useMemo(() => buildSettingsNav({ desktop, has: (id) => !uninstalled.includes(id) }), [desktop, uninstalled]);
  const known = useCallback((id: string) => nav.some((e) => e.id === id || e.children.some((c) => c.id === id)), [nav]);
  const [stored, setStored] = useState(() => readText(SECTION_KEY));
  const active = stored && known(stored) ? stored : (nav[0]?.id ?? "");
  const [navOpen, setNavOpen] = useState(readNavOpen);
  const { still } = useAppActivity();
  const [flash, setFlash] = useState<string | null>(null);
  const searchContext = useMemo(() => ({ query, report, active, flash, still }), [query, report, active, flash, still]);
  const expandNav = useCallback((id: string, open: boolean) =>
    setNavOpen((ids) => {
      if (ids.includes(id) === open) return ids;
      const next = open ? [...ids, id] : ids.filter((x) => x !== id);
      writeText(NAV_OPEN_KEY, JSON.stringify(next));
      return next;
    }),
    [],
  );
  const choose = useCallback((id: string) => {
    setStored(id);
    writeText(SECTION_KEY, id);
    const parent = id.split("#")[0];
    if (parent !== id) expandNav(parent, true);
  }, [expandNav]);
  const noMatches = query.length > 0 && !Object.values(sectionMatches).some(Boolean);
  const searchRef = useRef<HTMLInputElement>(null);

  // Finds a setting, since the webview has no find bar of its own.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pressed("settings.find", e)) {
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
            <IconButton icon={X} label="Clear search" variant="ghost" small className="absolute right-1 top-1/2 -translate-y-1/2" onClick={() => setSearch("")} />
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
                      <IconButton
                        icon={ChevronDown}
                        label={`${entry.title} sub sections`}
                        variant="ghost"
                        small
                        className={open ? undefined : "-rotate-90"}
                        aria-expanded={open}
                        aria-controls={childrenId}
                        onClick={() => expandNav(entry.id, !open)}
                      />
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
          <ShortcutSettings hotkeys={hotkeys} desktop={desktop} onEdit={editHotkey} />
        </Section>

        <Section id="keymap" icon={Keyboard} title="In-app shortcuts">
          <KeymapSettings globals={hotkeys.statuses} pause={hotkeys.pause} />
        </Section>

        <Section id="home" icon={Home} title="The Pulse">
          <Row title="Section backdrops" description="Home cards show their section's own picture and colours. Off gives every card the same dark gray glass.">
            <HomeBackdropsSwitch />
          </Row>
          <PresetSettings />
        </Section>

        <Section id="modules" icon={Package} title="Packages">
          <ModuleSettings />
        </Section>

        <Section id="navbar" icon={PanelLeft} title="Navigation">
          <NavigationSettings />
        </Section>

        {hotkeys.launchAtLogin !== null && (
          <Section id="startup" icon={Power} title="Startup">
            <StartupSettings launchAtLogin={hotkeys.launchAtLogin} setLaunchAtLogin={hotkeys.setLaunchAtLogin} />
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
          <AssistantSettings desktop={desktop} />
        </Section>

        {desktop && (has("archive") || has("observatory")) && (
          <Section id="vault" icon={FolderOpen} title="Vault">
            <VaultFolderSettings />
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
            <EngineSettings />
          </Section>
        )}

        <HintSettings />

        <Section id="notifications" icon={Bell} title="Notifications">
          <NotificationSettings />
        </Section>

        {has("orbit") && (
          <Section id="orbit" icon={Orbit} title="The Orbit">
            <OrbitSettings />
          </Section>
        )}

        {has("financials") && (
          <Section id="financials" icon={Wallet} title="The Vault">
            <FinancialsSettings desktop={desktop} />
          </Section>
        )}

        {has("jobs") && (
          <Section id="voyage" icon={Compass} title="The Voyage">
            <VoyageSettings />
          </Section>
        )}

        {has("posts") && (
          <Section id="signal" icon={RadioTower} title="The Signal">
            <SignalSettings />
          </Section>
        )}

        {has("trades") && (
          <Section id="ledger" icon={CandlestickChart} title="The Ledger">
            <LedgerSettings />
          </Section>
        )}

        {has("observatory") && (
          <Section id="observatory" icon={Telescope} title="The Observatory">
            <ObservatorySettings />
          </Section>
        )}

        {has("mail") && (
          <Section id="mail" icon={Mail} title="The Courier">
            <CourierSettings />
          </Section>
        )}

        {has("weather") && (
          <Section id="atmosphere" icon={CloudSun} title="The Atmosphere">
            <AtmosphereSettings />
          </Section>
        )}

        <Section id="theme" icon={Palette} title="Appearance">
          <AppearanceSettings />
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
          <PerformanceSettings desktop={desktop} />
        </Section>

        {desktop && (
          <Section id="install" icon={Download} title="Install & update">
            <div className="py-3 first:pt-0 last:pb-0">
              <InstallerSection />
            </div>
          </Section>
        )}

        <Section id="data" icon={Database} title="Data">
          <DataSettings />
        </Section>

        <Section id="diagnostics" icon={Bug} title="Diagnostics">
          <DiagnosticsSettings desktop={desktop} />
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
