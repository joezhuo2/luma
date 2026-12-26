import { useThemeSettings } from "@/lib/themeSettings";
import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { m } from "framer-motion";
import { isDesktop } from "@/lib/platform";
import { usePortal } from "@/hooks/usePortal";
import { useFocusMuted } from "@/hooks/usePomodoro";
import { badgeLabel, type PortalBadge } from "@/lib/portalApps";
import { portal, selectBadgeTotal } from "@/lib/portalStore";
import { useNow, useOrbitReady } from "@/hooks/useOrbitReview";
import { readyTitle } from "@/lib/orbitReview";
import { navLayout, navSettings, useNavSettings } from "@/lib/navSettings";
import { isInstalled, useInstalledModules } from "@/lib/installedModules";
import { MODULE_IDS, moduleById, type TabId } from "@/modules/registry";

export type { TabId };

interface Tab {
  id: TabId;
  label: string;
  icon: React.ElementType;
}

/** Every page's label and icon, from its module manifest (src/modules/). Order and grouping come from Settings → Navigation (src/lib/navSettings.ts). */
export const TAB_INFO = Object.fromEntries(MODULE_IDS.map((id) => [id, { id, label: moduleById[id].label, icon: moduleById[id].icon }])) as Record<TabId, Tab>;

/** Installed, and not a desktop-only module on the web. */
export const tabAvailable = (id: TabId) => isInstalled(id) && (isDesktop() || !moduleById[id].desktopOnly);

export const visibleTabIds = (): TabId[] => {
  const { top, bottom } = navLayout(navSettings.getState(), tabAvailable);
  return [...top, ...bottom];
};

/** The phone bar has room for the views, not the tools. */
const PHONE_TABS = new Set<TabId>(MODULE_IDS.filter((id) => moduleById[id].phone));

/** The Terminal, Portal, Nebula, Atmosphere, Archive, Horizon, Engine, and Orbit tabs restyle the sidebar to match their pages. */
type SidebarMode = "default" | "terminal" | "portal" | "nebula" | "atmosphere" | "obsidian" | "horizon" | "engine" | "orbit" | "observatory" | "settings" | "home" | "voyage" | "signal";

interface SidebarNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
}

const activePillStyle: Record<SidebarMode, React.CSSProperties> = {
  default: { background: "var(--nav-active-bg, hsl(239 84% 67% / 0.15))", border: "1px solid var(--nav-active-border, hsl(239 84% 67% / 0.25))" },
  terminal: { background: "#000", border: "1px solid rgb(255 255 255 / 0.25)" },
  // Colours come from the Portal palette on the page root (index.css).
  portal: {
    background: "color-mix(in srgb, var(--portal-a) 18%, transparent)",
    border: "1px solid color-mix(in srgb, var(--portal-a) 45%, transparent)",
    boxShadow: "0 0 18px color-mix(in srgb, var(--portal-a) 35%, transparent)",
  },
  // Colours come from the --nebula-* variables on the page root (Index.tsx).
  nebula: {
    background: "color-mix(in srgb, var(--nebula-a) 22%, transparent)",
    border: "1px solid color-mix(in srgb, var(--nebula-c) 40%, transparent)",
    boxShadow: "0 0 18px color-mix(in srgb, var(--nebula-b) 30%, transparent)",
  },
  atmosphere: {
    background: "rgb(45 212 191 / 0.16)",
    border: "1px solid rgb(125 211 252 / 0.38)",
    boxShadow: "0 0 18px rgb(52 211 153 / 0.28)",
  },
  obsidian: {
    background: "rgb(168 85 247 / 0.22)",
    border: "1px solid rgb(216 180 254 / 0.4)",
    boxShadow: "0 0 18px rgb(168 85 247 / 0.35)",
  },
  horizon: {
    background: "rgb(59 130 246 / 0.2)",
    border: "1px solid rgb(147 197 253 / 0.4)",
    boxShadow: "0 0 18px rgb(59 130 246 / 0.35)",
  },
  engine: {
    background: "rgb(249 115 22 / 0.2)",
    border: "1px solid rgb(253 186 116 / 0.4)",
    boxShadow: "0 0 18px rgb(249 115 22 / 0.35)",
  },
  orbit: {
    background: "linear-gradient(120deg, rgb(125 211 252 / 0.2), rgb(196 181 253 / 0.16))",
    border: "1px solid rgb(186 230 253 / 0.42)",
    boxShadow: "0 0 18px rgb(125 211 252 / 0.3)",
  },
  observatory: {
    background: "rgb(165 180 252 / 0.18)",
    border: "1px solid rgb(226 232 240 / 0.4)",
    boxShadow: "0 0 18px rgb(129 140 248 / 0.3)",
  },
  settings: {
    background: "rgb(244 114 182 / 0.18)",
    border: "1px solid rgb(251 182 160 / 0.4)",
    boxShadow: "0 0 18px rgb(244 114 182 / 0.3)",
  },
  home: {
    background: "rgb(246 220 164 / 0.16)",
    border: "1px solid rgb(246 220 164 / 0.38)",
    boxShadow: "0 0 18px rgb(207 224 255 / 0.25)",
  },
  voyage: {
    background: "hsl(41 62% 66% / 0.16)",
    border: "1px solid hsl(41 62% 66% / 0.4)",
    boxShadow: "0 0 18px hsl(41 62% 60% / 0.25)",
  },
  signal: {
    background: "hsl(152 48% 62% / 0.16)",
    border: "1px solid hsl(152 48% 62% / 0.4)",
    boxShadow: "0 0 18px hsl(152 48% 55% / 0.25)",
  },
};

/**
 * Memoized, and never told whether the sidebar is expanded: the label fades
 * with CSS off the shell's `data-expanded`, so hovering the sidebar
 * re-renders no buttons.
 */
const SidebarButton = memo(function SidebarButton({
  tab,
  active,
  mode,
  badge,
  badgeTitle,
  onSelect,
}: {
  tab: Tab;
  active: boolean;
  mode: SidebarMode;
  badge?: PortalBadge | null;
  /** Spoken in place of "Unread" for a dot badge. */
  badgeTitle?: string;
  onSelect: (tab: TabId) => void;
}) {
  const textClass =
    mode === "terminal"
      ? active
        ? "text-neutral-50"
        : "text-neutral-500 hover:text-neutral-100 hover:bg-white/5"
      : mode === "portal" || mode === "nebula" || mode === "atmosphere" || mode === "obsidian" || mode === "horizon" || mode === "engine" || mode === "orbit" || mode === "observatory" || mode === "voyage" || mode === "signal"
        ? active
          ? "text-white"
          : "text-white/60 hover:text-white hover:bg-white/5"
        : active
          ? "text-[color:var(--nav-active-fg,hsl(var(--primary-foreground)))]"
          : "text-muted-foreground hover:text-foreground";
  const radius = mode === "terminal" ? "rounded-sm" : "rounded-lg";
  return (
    <button
      onClick={() => onSelect(tab.id)}
      data-active={active || undefined}
      className={`relative flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap overflow-hidden ${radius} ${textClass}`}
    >
      <span className="relative z-10 shrink-0">
        <tab.icon className="w-4 h-4" />
        {badge != null && (
          <span
            className={`sidebar-badge ${badge === "dot" ? "sidebar-badge-dot" : ""} ${tab.id === "orbit" ? "orbit-badge" : ""}`}
            aria-label={badge === "dot" ? (badgeTitle ?? "Unread") : `${badge} unread`}
            title={badge === "dot" ? badgeTitle : undefined}
          >
            {badgeLabel(badge)}
          </span>
        )}
      </span>
      <span className="sidebar-reveal relative z-10">{tab.label}</span>
    </button>
  );
});

/**
 * Collapsed, the sidebar is 64px wide with a 1px right border. Padding of 12px
 * left and 11px right leaves a 40px button, so a 16px icon behind 12px of
 * button padding sits exactly centred in its highlight.
 *
 * A fixed 64px spacer holds the sidebar's place in the row, and the panel
 * itself is positioned over the page, so expanding it never re-lays out
 * <main> or the view. Expanding is a `data-expanded` attribute set straight
 * on the spacer: no React state, so hovering re-renders nothing, and the
 * width, labels and headers follow it in CSS (`.sidebar-shell` in index.css).
 * The Portal is the exception: its apps are native webviews drawn above the
 * page, which would hide the expanded panel, so there it expands only once
 * the webview has been swapped for a snapshot.
 */
export function SidebarNav({ activeTab, onTabChange }: SidebarNavProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const pillPlaced = useRef(false);
  const releaseHover = useRef<(() => void) | null>(null);
  const hovering = useRef(false);
  const portalState = usePortal();
  const { onScreen } = portalState;
  const overPortal = (activeTab === "portal" || activeTab === "fun") && isDesktop();
  // Over the Portal the app's native webview would cover the expanded panel,
  // so it is swapped for a snapshot while the pointer is on the sidebar.
  const setExpanded = (on: boolean) => {
    hovering.current = on;
    shellRef.current?.toggleAttribute("data-expanded", on && !(overPortal && onScreen));
    if (on && overPortal && !releaseHover.current) releaseHover.current = portal.occlude();
    else if (!on) {
      releaseHover.current?.();
      releaseHover.current = null;
    }
  };
  useEffect(() => {
    if (hovering.current && !onScreen) shellRef.current?.toggleAttribute("data-expanded", true);
  }, [onScreen]);
  useEffect(() => () => releaseHover.current?.(), []);
  // A running focus session mutes the Portal's badges (v0.9.5).
  const portalTotal = selectBadgeTotal(portalState);
  const portalBadge = useFocusMuted() ? null : portalTotal;
  const orbitReady = useOrbitReady(useNow());
  useInstalledModules();
  const layout = navLayout(useNavSettings(), tabAvailable);
  const monochrome = useThemeSettings().theme === "default";
  const pageMode: SidebarMode =
    activeTab === "terminal"
      ? "terminal"
      : activeTab === "portal" || activeTab === "fun"
        ? "portal"
        : activeTab === "nebula"
          ? "nebula"
          : activeTab === "weather"
            ? "atmosphere"
            : activeTab === "archive"
              ? "obsidian"
              : activeTab === "calendar"
                ? "horizon"
                : activeTab === "tasks"
                  ? "engine"
                  : activeTab === "orbit"
                    ? "orbit"
                    : activeTab === "observatory"
                      ? "observatory"
                      : activeTab === "settings"
                        ? "settings"
                        : activeTab === "home"
                          ? "home"
                          : activeTab === "jobs"
                            ? "voyage"
                            : activeTab === "posts"
                              ? "signal"
                              : "default";
  const mode: SidebarMode = monochrome ? "default" : pageMode;
  const terminal = mode === "terminal";
  const sidebarClass = terminal
    ? "sidebar-terminal"
    : mode === "portal"
      ? "sidebar-portal"
      : mode === "nebula"
        ? "sidebar-nebula"
        : mode === "atmosphere"
          ? "sidebar-atmosphere"
          : mode === "obsidian"
            ? "sidebar-obsidian"
            : mode === "horizon" || mode === "voyage"
              ? "sidebar-horizon"
              : mode === "engine"
                ? "sidebar-engine"
                : mode === "orbit"
                  ? "sidebar-orbit"
                  : mode === "observatory" || mode === "signal"
                    ? "sidebar-observatory"
                    : mode === "settings"
                      ? "sidebar-settings"
                      : mode === "home"
                        ? "sidebar-home"
                        : "";

  // The highlight is one element moved with a CSS transform, so the slide runs
  // on the compositor and stays smooth while the next page mounts.
  const order = [...layout.top, ...layout.bottom].join();
  useLayoutEffect(() => {
    const aside = asideRef.current;
    const pill = pillRef.current;
    if (!aside || !pill) return;
    const place = () => {
      const active = aside.querySelector<HTMLElement>("[data-active]");
      pill.style.opacity = active ? "1" : "0";
      if (!active) return;
      if (!pillPlaced.current) pill.style.transition = "none";
      pill.style.height = `${active.offsetHeight}px`;
      pill.style.transform = `translateY(${active.offsetTop}px)`;
      if (!pillPlaced.current) {
        void pill.offsetHeight;
        pill.style.transition = "";
        pillPlaced.current = true;
      }
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(aside);
    return () => observer.disconnect();
  }, [activeTab, order]);

  const button = (tab: Tab, badge?: PortalBadge | null, badgeTitle?: string) => (
    <SidebarButton
      key={tab.id}
      tab={tab}
      active={activeTab === tab.id}
      mode={mode}
      badge={badge}
      badgeTitle={badgeTitle}
      onSelect={onTabChange}
    />
  );
  const navButton = (id: TabId) =>
    id === "orbit" && orbitReady.unseen.length
      ? button(TAB_INFO.orbit, "dot", readyTitle(orbitReady.unseen))
      : id === "portal"
        ? button(TAB_INFO.portal, portalBadge)
        : button(TAB_INFO[id]);

  return (
    <div ref={shellRef} className="sidebar-shell hidden md:block">
      <aside
        ref={asideRef}
        onMouseEnter={() => setExpanded(true)}
        onMouseLeave={() => setExpanded(false)}
        className={`sidebar-panel flex flex-col glass-card border-r border-t-0 border-b-0 border-l-0 rounded-none pl-3 pr-[11px] pb-4 pt-8 gap-2 overflow-hidden ${sidebarClass}`}
      >
        <div ref={pillRef} aria-hidden className={`sidebar-pill ${terminal ? "rounded-sm" : "rounded-lg"}`} style={activePillStyle[mode]} />
        <button
          type="button"
          onClick={() => onTabChange("home")}
          className={`block w-full text-left mb-8 px-3 whitespace-nowrap overflow-hidden cursor-pointer transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${terminal ? "rounded-sm" : "rounded-lg"}`}
          aria-label="Go to home"
        >
          {/* Both headers stay mounted in one grid cell and cross-fade, so the
              cell is always the taller (expanded) height: swapping them changed
              the header's height and nudged every icon below it. */}
          <div className="grid">
            <div className="sidebar-reveal [grid-area:1/1]">
              {terminal ? (
                <h1 className="text-xl font-bold tracking-tight terminal-font">
                  <span className="terminal-glitch-text" data-text="Luma">Luma</span>
                </h1>
              ) : (
                <h1 className="text-xl font-bold tracking-tight">
                  <span className="text-gradient-indigo">Luma</span>
                </h1>
              )}
              <p className={`text-xs mt-1 ${terminal ? "terminal-font text-neutral-500" : "text-muted-foreground"}`}>
                Productivity Ecosystem
              </p>
            </div>
            <div className="sidebar-conceal [grid-area:1/1]" aria-hidden>
              <h1 className={`text-xl font-bold tracking-tight ${terminal ? "terminal-font" : ""}`}>
                {terminal ? (
                  <span className="terminal-glitch-text" data-text="L">L</span>
                ) : (
                  <span className="text-gradient-indigo">L</span>
                )}
              </h1>
            </div>
          </div>
        </button>
        <nav className="flex flex-col gap-1">{layout.top.map(navButton)}</nav>
        <div className="mt-auto flex flex-col gap-1">{layout.bottom.map(navButton)}</div>
      </aside>
    </div>
  );
}

export function BottomNav({ activeTab, onTabChange }: SidebarNavProps) {
  const orbitReady = useOrbitReady(useNow());
  useInstalledModules();
  const { top, bottom } = navLayout(useNavSettings(), tabAvailable);
  const phoneTabs = [...top, ...bottom].filter((id) => PHONE_TABS.has(id)).map((id) => TAB_INFO[id]);
  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 glass-card rounded-none border-l-0 border-r-0 border-b-0 px-2 py-1 flex justify-around">
      {phoneTabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={`relative flex flex-col items-center gap-0.5 py-2 px-2 text-[11px] font-medium transition-colors ${
              isActive ? "text-primary" : "text-muted-foreground"
            }`}
          >
            {isActive && (
              <m.div
                layoutId="bottom-active"
                className="absolute -top-0.5 w-8 h-0.5 rounded-full bg-primary"
                transition={{ type: "spring", bounce: 0, duration: 0.3 }}
              />
            )}
            <span className="relative">
              <tab.icon className="w-5 h-5" />
              {tab.id === "orbit" && orbitReady.unseen.length > 0 && (
                <span className="sidebar-badge sidebar-badge-dot orbit-badge" role="status" aria-label={readyTitle(orbitReady.unseen)} />
              )}
            </span>
            <span>{tab.label.replace("The ", "")}</span>
          </button>
        );
      })}
    </nav>
  );
}
