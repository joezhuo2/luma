/**
 * The Home tab's bottom row: one box each for The Nebula, The Portal and the
 * Terminal. Each box and the space around it wear that page's look (index.css,
 * "Home spaces"), following the user's Nebula palette; the Portal box sits over
 * its black hole.
 */
import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ChevronRight, Gamepad2, Orbit, Sparkles } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { AppIcon } from "@/components/portal/PortalNavbar";import { GlassTip } from "@/components/ui/glass-tooltip";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { CardLink } from "./CardLink";
import { useHarness } from "@/hooks/useHarness";
import { usePortal } from "@/hooks/usePortal";
import { harnessNative } from "@/lib/harness/native";
import { parseStateFile } from "@/lib/harness/store";
import type { ChatMeta } from "@/lib/harness/types";
import { isDesktop } from "@/lib/platform";
import { badgeLabel } from "@/lib/portalApps";
import { useImageBackdrop } from "@/lib/imageBackdrop";
import { portal, selectBadgeTotal } from "@/lib/portalStore";
import { streak } from "@/lib/funGames";
import { fun } from "@/lib/funStore";
import { toLocalDateStr } from "@/lib/utils";

const plural = (n: number, word: string) => `${n} ${word}${n !== 1 ? "s" : ""}`;

export function NebulaSpace({ onClick }: { onClick?: () => void }) {
  const desktop = isDesktop();
  const { hydrated, chats, projects, runtime, theme } = useHarness();

  // The store fills on the first Nebula visit. Until then, read the saved chat
  // index directly: a plain file read that starts no agents.
  const saved = useQuery({
    queryKey: ["nebula", "state-file"],
    queryFn: async () => parseStateFile(await harnessNative.stateLoad()),
    enabled: desktop && !hydrated,
    staleTime: 60_000,
  });
  const index = hydrated ? { chats, projects } : saved.data;
  const running = Object.values(runtime).filter((r) => r.running).length;
  const latest = index?.chats.reduce<ChatMeta | null>((a, c) => (!a || c.updatedAt > a.updatedAt ? c : a), null);

  const style = {
    "--nebula-a": theme.colors[0],
    "--nebula-b": theme.colors[1],
    "--nebula-c": theme.colors[2],
  } as React.CSSProperties;

  return (
    <div className="home-space home-space-nebula" data-stars={theme.stars.enabled || undefined} style={style}>
      <div className="home-card-nebula relative h-full p-6 group">
        <CardLink label="Open The Nebula" onClick={onClick} />
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs uppercase tracking-widest font-semibold text-primary">The Nebula</p>
          <Sparkles className="w-4 h-4 home-nebula-icon" />
        </div>

        {!desktop ? (
          <p className="text-sm text-white/60">Agents run in the desktop app.</p>
        ) : !index ? (
          <SkeletonLines count={2} />
        ) : index.chats.length === 0 ? (
          <p className="text-sm text-white/60">No chats yet. Open the Nebula to start one.</p>
        ) : (
          <>
            <div className="flex items-baseline gap-2 mb-3">
              <AnimatedNumber className="text-3xl font-bold" value={index.chats.length} />
              <span className="text-sm text-white/60">
                {index.chats.length !== 1 ? "chats" : "chat"} across {plural(index.projects.length, "project")}
              </span>
            </div>
            {latest && (
              <p className="text-sm truncate text-white/80">
                <span className="text-white/60">Last · </span>
                <span data-private>{latest.title || "Untitled chat"}</span>
                <span className="text-[11px] text-white/60 ml-2">
                  {formatDistanceToNow(latest.updatedAt, { addSuffix: true })}
                </span>
              </p>
            )}
            {running > 0 && (
              <p className="flex items-center gap-2 text-xs mt-2 text-white/75">
                <span className="glow-dot home-nebula-pulse" />
                {plural(running, "agent")} running
              </p>
            )}
          </>
        )}

        <p className="flex items-center gap-1 text-xs text-white/60 group-hover:text-white transition-colors mt-3">
          Enter the Nebula <ChevronRight className="w-3.5 h-3.5" />
        </p>
      </div>
    </div>
  );
}

export function PortalSpace({ onClick }: { onClick?: () => void }) {
  const state = usePortal();
  const { apps, badges } = state;
  const unread = selectBadgeTotal(state);
  const { url: backdropUrl, opacity: backdropOpacity } = useImageBackdrop("portal", "card");
  const shown = apps.slice(0, 6);

  const openApp = (id: string) => {
    portal.setActive(id);
    onClick?.();
  };

  return (
    <div className="home-space home-space-portal">
      <span aria-hidden="true" className="home-backdrop-scene">
        {backdropUrl && <span className="home-backdrop-image" style={{ backgroundImage: `url("${backdropUrl}")`, opacity: backdropOpacity }} />}
      </span>
      <div className="home-card-portal relative h-full p-6 group">
        <CardLink label="Open The Portal" onClick={onClick} />
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs uppercase tracking-widest font-semibold text-primary">The Portal</p>
          <Orbit className="w-4 h-4 portal-accent portal-orbit-icon" />
        </div>

        {apps.length === 0 ? (
          <p className="text-sm text-white/60">No apps connected. Open the Portal to add one.</p>
        ) : (
          <>
            <div className="flex items-baseline gap-2 mb-3">
              <AnimatedNumber className="text-3xl font-bold text-white" value={apps.length} />
              <span className="text-sm text-white/60">
                {apps.length !== 1 ? "apps" : "app"} connected
                {unread != null && (unread === "dot" ? " · new activity" : ` · ${unread} unread`)}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {shown.map((app) => {
                const badge = badges[app.id];
                return (
                  <GlassTip
                    key={app.id}
                    label={app.name}
                    hint="Open in the Portal"
                    tone="portal"
                  >
                    <button onClick={() => openApp(app.id)} className="home-portal-app z-10" aria-label={`Open ${app.name}`}>
                      <AppIcon app={app} size={18} />
                      {badge != null && (
                        <span className={`sidebar-badge ${badge === "dot" ? "sidebar-badge-dot" : ""}`}>
                          {badgeLabel(badge)}
                        </span>
                      )}
                    </button>
                  </GlassTip>
                );
              })}
              {apps.length > shown.length && (
                <span className="home-portal-app text-[11px] text-white/60">+{apps.length - shown.length}</span>
              )}
            </div>
          </>
        )}

        <p className="flex items-center gap-1 text-xs text-white/60 group-hover:text-white transition-colors mt-3">
          Step through <ChevronRight className="w-3.5 h-3.5" />
        </p>
      </div>
    </div>
  );
}

export function ArcadeSpace({ onClick }: { onClick?: () => void }) {
  const { games, results } = useSyncExternalStore(fun.subscribe, fun.getState);
  const today = toLocalDateStr();
  const played = games.filter((g) => results.some((r) => r.game === g.id && r.date === today)).length;
  const best = Math.max(0, ...games.map((g) => streak(results, g.id, today)));
  const shown = games.slice(0, 6);

  const openGame = (id: string) => {
    fun.setActive(id);
    onClick?.();
  };

  return (
    <div className="home-space home-space-portal">
      <div className="home-card-portal relative h-full p-6 group">
        <CardLink label="Open The Arcade" onClick={onClick} />
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs uppercase tracking-widest font-semibold text-primary">The Arcade</p>
          <Gamepad2 className="w-4 h-4 portal-accent" />
        </div>

        {games.length === 0 ? (
          <p className="text-sm text-white/60">No games yet. Open the Arcade to add one.</p>
        ) : (
          <>
            <div className="flex items-baseline gap-2 mb-3">
              <AnimatedNumber className="text-3xl font-bold text-white" value={played} />
              <span className="text-sm text-white/60">
                of {games.length} played today
                {best > 0 && ` · ${best} day streak`}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {shown.map((game) => (
                <GlassTip key={game.id} label={game.name} hint="Play in the Arcade" tone="portal">
                  <button onClick={() => openGame(game.id)} className="home-portal-app z-10" aria-label={`Play ${game.name}`}>
                    <AppIcon app={game} size={18} />
                  </button>
                </GlassTip>
              ))}
              {games.length > shown.length && (
                <span className="home-portal-app text-[11px] text-white/60">+{games.length - shown.length}</span>
              )}
            </div>
          </>
        )}

        <p className="flex items-center gap-1 text-xs text-white/60 group-hover:text-white transition-colors mt-3">
          Enter the Arcade <ChevronRight className="w-3.5 h-3.5" />
        </p>
      </div>
    </div>
  );
}

export function TerminalSpace({ onClick }: { onClick?: () => void }) {
  const desktop = isDesktop();

  return (
    <div className="home-space home-space-terminal">
      <div className="home-card-terminal terminal-glitch-frame relative h-full p-6 group terminal-font">
        <CardLink label="Open Luna Terminal" onClick={onClick} />
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs uppercase tracking-[0.2em] font-semibold">
            <span className="terminal-glitch-text" data-text="Terminal">Terminal</span>
          </p>
          <span className="text-[11px] text-neutral-500">{desktop ? "tty" : "offline"}</span>
        </div>

        <div className="space-y-1 text-sm">
          {!desktop ? (
            <p className="text-neutral-400">
              <span className="text-neutral-600">$</span> shell runs in the desktop app
            </p>
          ) : (
            <p className="text-neutral-300">
              <span className="text-neutral-600">$</span> tabs, splits, suggestions
            </p>
          )}
          <p className="text-neutral-400 group-hover:text-neutral-50 transition-colors pt-1">
            <span className="text-neutral-600">$</span> open
            <span className="home-terminal-cursor">_</span>
          </p>
        </div>
      </div>
    </div>
  );
}
