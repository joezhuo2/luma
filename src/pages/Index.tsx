import { lazy, memo, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppProvider } from "@/contexts/AppContext";
import { appUi, useAppUi } from "@/lib/appUi";
import { recordRecent } from "@/lib/recents";
import { useAuth } from "@/contexts/AuthContext";
import ImportPage from "@/components/auth/ImportPage";
import AppSplash from "@/components/layout/AppSplash";
import { toast } from "sonner";
import { SidebarNav, BottomNav, visibleTabIds, type TabId } from "@/components/layout/Navigation";
import { AnimatePresence } from "framer-motion";
import NebulaBackdrop from "@/components/layout/NebulaBackdrop";
import ObsidianBackdrop from "@/components/layout/ObsidianBackdrop";
import AtmosphereBackdrop from "@/components/layout/AtmosphereBackdrop";
import ImageBackdrop from "@/components/layout/ImageBackdrop";
import BackdropSlot from "@/components/layout/BackdropSlot";
import FluxLines from "@/components/layout/FluxLines";
import { look } from "@/lib/look";
import { useThemeSettings } from "@/lib/themeSettings";
import { useHarness } from "@/hooks/useHarness";
import { isDesktop } from "@/lib/platform";
import { hidePortal } from "@/lib/portalNative";
import { ItemOpener } from "@/components/ItemOpener";
import QuickAddDialog from "@/components/QuickAddDialog";
import { useTrayQuickAdd } from "@/hooks/useTrayQuickAdd";
import { useLayoutPresets } from "@/hooks/useLayoutPresets";
import { usePrivacyHotkey } from "@/hooks/usePrivacyHotkey";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { useDndHotkey, useHomeHotkey, useOpenTab, usePaletteHotkey } from "@/hooks/useGlobalHotkey";
import { inTerminal } from "@/lib/hotkey";
import { isSearchShortcut } from "@/lib/keymap";
import { useVaultLiveUpdates } from "@/hooks/useVault";
import { useAppActivity } from "@/lib/appActivity";
import OrbitReadyNotifier from "@/modules/orbit/OrbitReadyNotifier";
import { TaskbarBridge } from "@/modules/taskbar/TaskbarBridge";
import { FilesBridge } from "@/modules/files/FilesBridge";
import { useShortcut } from "@/hooks/useShortcut";
import { stepTab } from "@/lib/stepTab";
import { installedModules, useInstalledModules } from "@/lib/installedModules";
import { isModuleId } from "@/modules/registry";
import { openTerminalWindow } from "@/lib/terminalNative";
import { LazyTaskForm, LazyTransactionDrawer, lazyViews as views, preloadViews, recordVisit, warmView } from "@/lib/viewLoader";
import { markFadeUnits } from "@/lib/viewFade";

const BackgroundJobs = lazy(() => import("@/components/BackgroundJobs"));
const CommandPalette = lazy(() => import("@/components/CommandPalette"));
const OneBoxDialog = lazy(() => import("@/components/OneBoxDialog"));

/** Tabs with a page backdrop of their own. */
const BACKDROP_TABS: ReadonlySet<TabId> = new Set(["home", "settings", "portal", "fun", "nebula", "weather", "archive", "calendar", "tasks", "orbit", "observatory", "jobs", "posts"]);

/**
 * How many page backdrops stay mounted. Only the current one, so a hidden
 * backdrop holds no canvas or WebGL memory; switching back rebuilds it.
 */
const KEPT_BACKDROPS = 1;

/** Long enough for the view's first content (and a preloaded chunk) to fade in. */
const VIEW_ENTER_MS = 500;

/**
 * Fades a newly opened view in. Opacity on this wrapper would cut off the
 * blur of every glass card inside it until the fade ended (opacity on an
 * ancestor of a backdrop-filter does that), so the cards flashed see-through
 * and then snapped back. Instead `data-entering` fades each glass card, and
 * the content beside them, on its own (`.view-enter` in index.css), marked by
 * `markFadeUnits` as content arrives. It is removed shortly after, so content
 * that appears later does not fade.
 */
function ViewEnter({ fade, children }: { fade: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !fade) return;
    markFadeUnits(el);
    const observer = new MutationObserver(() => markFadeUnits(el));
    observer.observe(el, { childList: true, subtree: true });
    const timer = window.setTimeout(() => {
      observer.disconnect();
      el.removeAttribute("data-entering");
    }, VIEW_ENTER_MS);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [fade]);
  return (
    <div ref={ref} className="view-enter" data-entering={fade ? "" : undefined}>
      {children}
    </div>
  );
}

function backdrop(tab: TabId, nebulaTheme: ReturnType<typeof useHarness>["theme"]) {
  switch (tab) {
    case "portal":
    case "fun":
      return <ImageBackdrop image="portal" />;
    case "nebula":
      return <NebulaBackdrop theme={nebulaTheme} />;
    case "weather":
      return <AtmosphereBackdrop />;
    case "archive":
      return <ObsidianBackdrop />;
    case "calendar":
    case "jobs":
      return <ImageBackdrop image="horizon" />;
    case "tasks":
      return <ImageBackdrop image="engine" />;
    case "orbit":
      return <ImageBackdrop image="orbit" />;
    case "observatory":
    case "posts":
      return <ImageBackdrop image="observatory" />;
    case "home":
      return <ImageBackdrop image="home" />;
    case "settings":
      return <ImageBackdrop image="settings" />;
    default:
      return null;
  }
}

const closeTaskForm = () => {
  appUi.setShowTaskForm(false);
  appUi.setEditingTask(null);
  if (appUi.getState().draft?.target === "task") appUi.setDraft(null);
};

const closeTransactionForm = () => {
  appUi.setShowTransactionForm(false);
  appUi.setEditingTransaction(null);
  if (appUi.getState().draft?.target === "transaction") appUi.setDraft(null);
};

// Each form subscribes to its own flags, so opening one re-renders only it.
function TaskFormOverlay() {
  const show = useAppUi((s) => s.showTaskForm);
  const editingTask = useAppUi((s) => s.editingTask);
  // Any edit form opened, from any page, counts as opening the task.
  const recentId = show ? editingTask?.id : undefined;
  useEffect(() => {
    if (recentId && editingTask) recordRecent({ kind: "task", id: recentId, title: editingTask.name });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentId]);
  return <AnimatePresence>{show && <LazyTaskForm editingTask={editingTask} onClose={closeTaskForm} />}</AnimatePresence>;
}

function TransactionFormOverlay() {
  const show = useAppUi((s) => s.showTransactionForm);
  const editingTransaction = useAppUi((s) => s.editingTransaction);
  return (
    <AnimatePresence>
      {show && <LazyTransactionDrawer editingTransaction={editingTransaction} onClose={closeTransactionForm} />}
    </AnimatePresence>
  );
}

function PictureReady() {
  const { visible } = useAppActivity();
  useEffect(() => {
    if (!visible || !isDesktop()) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        import("@tauri-apps/api/core").then(({ invoke }) => invoke("window_drawn")).catch(() => undefined);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [visible]);
  return null;
}

function VaultLiveUpdates() {
  useVaultLiveUpdates();
  return null;
}

/** Loaded the first time the box is opened, and kept from then on so its undo still works. */
function OneBoxOverlay() {
  const open = useAppUi((s) => !!s.oneBox);
  const [used, setUsed] = useState(false);
  if (open && !used) setUsed(true);
  return used ? <OneBoxDialog /> : null;
}

const GlobalOverlays = memo(function GlobalOverlays({ onOpen }: { onOpen: (tab: TabId) => void }) {
  useTrayQuickAdd(() => {
    if (!installedModules.isInstalled("archive")) return;
    appUi.setQuickAddDraft("");
    appUi.setShowQuickAdd(true);
  });
  const { uninstalled } = useInstalledModules();
  const has = (id: TabId) => !uninstalled.includes(id);
  return (
    <>
      {has("archive") && <VaultLiveUpdates />}
      <Suspense fallback={null}>
        <BackgroundJobs onOpen={onOpen} />
      </Suspense>
      <ItemOpener onOpen={onOpen} />
      <TaskbarBridge />
      <FilesBridge />
      <Suspense fallback={null}>
        <TaskFormOverlay />
        <TransactionFormOverlay />
      </Suspense>
      <QuickAddDialog />
      <Suspense fallback={null}>
        <OneBoxOverlay />
      </Suspense>
    </>
  );
});

const Index = () => {
  const { user, loading } = useAuth();
  const [activeTab, setActiveTabRaw] = useState<TabId>("home");
  const { uninstalled } = useInstalledModules();
  // Pages of uninstalled modules can't be opened; one uninstalled while open falls back to Home.
  const setActiveTab = useCallback((next: TabId | ((t: TabId) => TabId)) => {
    if (next === "terminal") {
      openTerminalWindow().catch((err: unknown) => toast.error("Could not open Luna Terminal", { description: err instanceof Error ? err.message : String(err) }));
      return;
    }
    setActiveTabRaw((t) => {
      const tab = typeof next === "function" ? next(t) : next;
      return installedModules.isInstalled(tab) ? tab : t;
    });
  }, []);
  if (uninstalled.includes(activeTab)) setActiveTabRaw("home");
  const { theme: nebulaTheme } = useHarness();
  const { still, seen, resting } = useAppActivity();
  const { theme, fluxLines } = useThemeSettings();
  const monochrome = theme === "default";
  const viewTab = useDeferredValue(activeTab);
  const View = views[viewTab];
  useHomeHotkey(() => setActiveTab("home"));
  useOpenTab((tab) => {
    const [page, section] = tab.split(":");
    if (!isModuleId(page)) return;
    if (section) appUi.setSettingsSection(section);
    setActiveTab(page);
  });
  useDndHotkey();
  usePrivacyHotkey();
  useLayoutPresets();
  useShortcut("general.nextPage", () => setActiveTab((t) => stepTab(visibleTabIds(), t, 1)));
  useShortcut("general.previousPage", () => setActiveTab((t) => stepTab(visibleTabIds(), t, -1)));

  // Most recent backdrop tabs first. Updated during render, so the new tab's
  // backdrop mounts in the same commit as its page.
  const [keptBackdrops, setKeptBackdrops] = useState<TabId[]>([]);
  if (BACKDROP_TABS.has(viewTab) && keptBackdrops[0] !== viewTab) {
    setKeptBackdrops([viewTab, ...keptBackdrops.filter((t) => t !== viewTab)].slice(0, KEPT_BACKDROPS));
  }

  // The search bar is an overlay over whichever tab is open.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const openOrbit = useCallback(() => setActiveTab("orbit"), [setActiveTab]);

  // Desktop global hotkey, the only search shortcut there. Toggles the bar when
  // the window was already in front; otherwise Rust shows the window and it
  // opens, so it never closes a bar left open while hidden.
  // Also toasts hotkeys that failed to register, so it stays mounted.
  usePaletteHotkey(useCallback((toggle: boolean) => setPaletteOpen((open) => (toggle ? !open : true)), []));

  // Web only: in-app Ctrl/Cmd+K toggles the bar. Skipped when something else
  // already handled the key, and inside the Terminal, whose keys belong to
  // the shell.
  useEffect(() => {
    if (isDesktop()) return;
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isSearchShortcut(e) || inTerminal(e)) return;
      e.preventDefault();
      setPaletteOpen((open) => !open);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const page = useMemo(
    () => (
      <ViewEnter key={viewTab} fade={!still}>
        <Suspense fallback={null}>
          <NoteNavigateContext.Provider value={setActiveTab}>
            <View onNavigate={setActiveTab} />
          </NoteNavigateContext.Provider>
          <PictureReady />
        </Suspense>
      </ViewEnter>
    ),
    [View, viewTab, still, setActiveTab],
  );
  const backdrops = useMemo(
    () =>
      monochrome || resting ? [] : [...keptBackdrops].sort().map((tab) => (
        <BackdropSlot key={tab} active={tab === viewTab}>
          {backdrop(tab, nebulaTheme)}
        </BackdropSlot>
      )),
    [keptBackdrops, viewTab, nebulaTheme, monochrome, resting],
  );

  // Runs once: fetches the most used views' chunks after Home has settled.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => (seen ? preloadViews(activeTab) : warmView(activeTab)), [seen]);

  useEffect(() => {
    recordVisit(activeTab);
  }, [activeTab]);

  useLayoutEffect(() => look.setSection(viewTab), [viewTab]);

  // Popups (dropdowns, pickers) portal to <body>, outside the page root, so
  // the Portal's, the Horizon's, the Engine's, the Orbit's and the Observatory's palettes go on
  // <body> too for them to pick up.
  useEffect(() => {
    const orbit = !monochrome;
    document.body.classList.toggle("portal-theme", orbit && (viewTab === "portal" || viewTab === "fun"));
    document.body.classList.toggle("horizon-theme", orbit && (viewTab === "calendar" || viewTab === "jobs"));
    document.body.classList.toggle("voyage-theme", orbit && viewTab === "jobs");
    document.body.classList.toggle("signal-theme", orbit && viewTab === "posts");
    document.body.classList.toggle("engine-theme", orbit && viewTab === "tasks");
    document.body.classList.toggle("orbit-theme", orbit && viewTab === "orbit");
    document.body.classList.toggle("observatory-theme", orbit && (viewTab === "observatory" || viewTab === "posts"));
    document.body.classList.toggle("obsidian-theme", orbit && viewTab === "archive");
    document.body.classList.toggle("settings-theme", orbit && viewTab === "settings");
  }, [viewTab, monochrome]);

  // Hide the Portal's native webview as soon as another tab is picked. The
  // page only unmounts after its exit animation, and the webview would sit
  // over everything until then.
  const portalOpened = useRef(false);
  useEffect(() => {
    if (activeTab === "portal" || activeTab === "fun") portalOpened.current = true;
    else if (portalOpened.current && isDesktop()) hidePortal().catch(() => undefined);
  }, [activeTab]);

  if (loading) return <><AppSplash /><PictureReady /></>;

  // AppProvider sits inside this check so it never loads the local data
  // before a pending import has filled it.
  if (!user) return <><ImportPage /><PictureReady /></>;

  const rootClass = monochrome
    ? "default-root"
    : viewTab === "portal" || viewTab === "fun"
        ? "portal-root"
        : viewTab === "nebula"
          ? "nebula-root"
          : viewTab === "weather"
            ? "atmosphere-root"
            : viewTab === "archive"
              ? "obsidian-root"
              : viewTab === "calendar"
                ? "horizon-root"
                : viewTab === "tasks"
                  ? "engine-root"
                  : viewTab === "orbit"
                    ? "orbit-root"
                    : viewTab === "observatory"
                      ? "observatory-root"
                      : viewTab === "home"
                        ? "home-root"
                        : viewTab === "settings"
                          ? "settings-root"
                          : viewTab === "jobs"
                            ? "horizon-root voyage-root"
                            : viewTab === "posts"
                              ? "observatory-root signal-root"
                              : "mesh-gradient-bg";
  // The Nebula page, sidebar, and backdrop read their colours from these.
  const rootStyle =
    viewTab === "nebula"
      ? ((monochrome
          ? { "--nebula-a": "#a3a3a3", "--nebula-b": "#737373", "--nebula-c": "#e5e5e5" }
          : { "--nebula-a": nebulaTheme.colors[0], "--nebula-b": nebulaTheme.colors[1], "--nebula-c": nebulaTheme.colors[2] }) as React.CSSProperties)
      : undefined;

  return (
    <AppProvider>
      <div data-app-look className={`h-screen flex isolate overflow-hidden ${rootClass}`} style={seen ? rootStyle : { display: "none" }}>
        {/* Leaving a tab hides its backdrop instead of unmounting it, so
            coming back skips the WebGL setup, canvas restart or image decode.
            Sorted, so switching never moves a backdrop's DOM node. */}
        {seen && backdrops}
        {seen && monochrome && fluxLines && !resting && <FluxLines />}
        {seen && <SidebarNav activeTab={activeTab} onTabChange={setActiveTab} />}
        <main className="flex-1 min-h-0 p-4 md:p-8 pb-24 md:pb-8 overflow-y-auto scrollbar-thin">
          {/* The last view leaves at once and the next fades in. Keyed, so
              each switch mounts a fresh ViewEnter. */}
          {seen && page}
        </main>
        {seen && <BottomNav activeTab={activeTab} onTabChange={setActiveTab} />}
        <GlobalOverlays onOpen={setActiveTab} />
        {!uninstalled.includes("orbit") && <OrbitReadyNotifier onOpen={openOrbit} />}
        {/* Inside the page root, so the page's theme reaches it. */}
        <Suspense fallback={null}>
          {seen && <CommandPalette open={paletteOpen} onClose={closePalette} onNavigate={setActiveTab} />}
        </Suspense>
      </div>
    </AppProvider>
  );
};

export default Index;
