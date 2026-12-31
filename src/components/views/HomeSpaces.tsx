import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Gamepad2, Orbit, Sparkles } from "lucide-react";
import { AppIcon } from "@/components/portal/PortalNavbar";
import { CardBars } from "@/components/cards/CardBars";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { useHarness } from "@/hooks/useHarness";
import { usePortal } from "@/hooks/usePortal";
import { streak } from "@/lib/funGames";
import { fun } from "@/lib/funStore";
import { harnessNative } from "@/lib/harness/native";
import { parseStateFile } from "@/lib/harness/store";
import { isDesktop } from "@/lib/platform";
import { badgeLabel } from "@/lib/portalApps";
import { portal, selectBadgeTotal } from "@/lib/portalStore";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { HomeCard, homeSize, type HomeCardProps } from "./HomeCard";

const plural = (n: number, word: string) => `${n} ${word}${n !== 1 ? "s" : ""}`;
const weekday = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });

export function NebulaSpace({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const desktop = isDesktop();
  const { hydrated, chats, projects, runtime, theme } = useHarness();

  const saved = useQuery({
    queryKey: ["nebula", "state-file"],
    queryFn: async () => parseStateFile(await harnessNative.stateLoad()),
    enabled: desktop && !hydrated,
    staleTime: 60_000,
  });
  const index = hydrated ? { chats, projects } : saved.data;
  const running = Object.values(runtime).filter((r) => r.running).length;
  const recent = index ? [...index.chats].sort((a, b) => b.updatedAt - a.updatedAt) : [];
  const perProject = (index?.projects ?? [])
    .map((p) => ({ label: p.name, value: recent.filter((c) => c.projectId === p.id).length }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  return (
    <HomeCard
      space="nebula"
      icon={Sparkles}
      onOpen={onClick}
      loading={desktop && !index && !saved.isError}
      spaceProps={{
        "data-stars": theme.stars.enabled || undefined,
        style: { "--nebula-a": theme.colors[0], "--nebula-b": theme.colors[1], "--nebula-c": theme.colors[2] } as React.CSSProperties,
      }}
    >
      {!desktop ? (
        <p className="text-sm text-muted-foreground">Agents run in the desktop app.</p>
      ) : !index ? (
        <p className="text-sm text-muted-foreground">Could not read your chats. Open The Nebula to try again.</p>
      ) : recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">No chats yet. Open The Nebula to start one.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={recent.length} />
                <span className="truncate text-sm text-muted-foreground">
                  {recent.length !== 1 ? "chats" : "chat"} in {plural(index.projects.length, "project")}
                </span>
              </p>
              {running > 0 && <p className="text-xs text-primary">{plural(running, "agent")} running</p>}
              {w * h === 1 && (
                <p data-private className="mt-1 truncate text-sm">
                  {recent[0].title || "Untitled chat"}
                </p>
              )}
            </>
          }
          list={(lines) => (
            <ul>
              {recent.slice(0, lines).map((c) => (
                <CardLine key={c.id} end={formatDistanceToNow(c.updatedAt, { addSuffix: true })}>
                  {c.title || "Untitled chat"}
                </CardLine>
              ))}
            </ul>
          )}
          extra={big && perProject.length > 0 && <CardBars label="Chats per project" bars={perProject} format={(n) => plural(n, "chat")} />}
        />
      )}
    </HomeCard>
  );
}

const APPS_SHOWN = 5;

export function PortalSpace({ onClick, ...card }: HomeCardProps) {
  const { w, h, max } = homeSize(card);
  const state = usePortal();
  const { apps, badges } = state;
  const unread = selectBadgeTotal(state);

  const openApp = (id: string) => {
    portal.setActive(id);
    onClick?.();
  };

  return (
    <HomeCard space="portal" image="portal" icon={Orbit} onOpen={onClick}>
      {apps.length === 0 ? (
        <p className="text-sm text-muted-foreground">No apps connected. Open The Portal to add one.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={apps.length} />
                <span className="truncate text-sm text-muted-foreground">
                  {apps.length !== 1 ? "apps" : "app"} connected
                  {unread != null && (unread === "dot" ? " · new activity" : ` · ${unread} unread`)}
                </span>
              </p>
              {w * h === 1 && (
                <div className="mt-3 flex gap-2 pt-1">
                  {apps.slice(0, APPS_SHOWN).map((app) => (
                    <GlassTip key={app.id} label={app.name} tone="portal">
                      <button onClick={() => openApp(app.id)} className="home-portal-app" aria-label={`Open ${app.name}`}>
                        <AppIcon app={app} size={18} />
                        {badges[app.id] != null && <span className={`sidebar-badge ${badges[app.id] === "dot" ? "sidebar-badge-dot" : ""}`}>{badgeLabel(badges[app.id])}</span>}
                      </button>
                    </GlassTip>
                  ))}
                  {apps.length > APPS_SHOWN && <span className="home-portal-app text-[11px] text-muted-foreground">+{apps.length - APPS_SHOWN}</span>}
                </div>
              )}
            </>
          }
          list={(lines) => (
            <ul>
              {apps.slice(0, lines).map((app) => (
                <CardLine
                  key={app.id}
                  icon={<AppIcon app={app} size={16} />}
                  end={badges[app.id] != null ? (badges[app.id] === "dot" ? "New" : badgeLabel(badges[app.id])) : undefined}
                  onClick={() => openApp(app.id)}
                >
                  {app.name}
                </CardLine>
              ))}
            </ul>
          )}
        />
      )}
    </HomeCard>
  );
}

export function ArcadeSpace({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { games, results } = useSyncExternalStore(fun.subscribe, fun.getState);
  const today = toLocalDateStr();
  const playedOn = (day: string) => games.filter((g) => results.some((r) => r.game === g.id && r.date === day)).length;
  const played = playedOn(today);
  const best = Math.max(0, ...games.map((g) => streak(results, g.id, today)));

  const openGame = (id: string) => {
    fun.setActive(id);
    onClick?.();
  };

  return (
    <HomeCard space="portal" icon={Gamepad2} onOpen={onClick}>
      {games.length === 0 ? (
        <p className="text-sm text-muted-foreground">No games yet. Open The Arcade to add one.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={played} />
                <span className="truncate text-sm text-muted-foreground">
                  of {games.length} played today
                  {best > 0 && ` · ${best} day streak`}
                </span>
              </p>
              {w * h === 1 && (
                <div className="mt-3 flex gap-2 pt-1">
                  {games.slice(0, APPS_SHOWN).map((game) => (
                    <GlassTip key={game.id} label={game.name} tone="portal">
                      <button onClick={() => openGame(game.id)} className="home-portal-app" aria-label={`Play ${game.name}`}>
                        <AppIcon app={game} size={18} />
                      </button>
                    </GlassTip>
                  ))}
                  {games.length > APPS_SHOWN && <span className="home-portal-app text-[11px] text-muted-foreground">+{games.length - APPS_SHOWN}</span>}
                </div>
              )}
            </>
          }
          list={(lines) => (
            <ul>
              {games.slice(0, lines).map((game) => {
                const days = streak(results, game.id, today);
                return (
                  <CardLine
                    key={game.id}
                    icon={<AppIcon app={game} size={16} />}
                    end={results.some((r) => r.game === game.id && r.date === today) ? "Played" : days ? plural(days, "day") : undefined}
                    onClick={() => openGame(game.id)}
                  >
                    {game.name}
                  </CardLine>
                );
              })}
            </ul>
          )}
          extra={
            big && (
              <CardBars
                label="Games played, last 7 days"
                bars={Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({ label: weekday(day), value: playedOn(day) }))}
                format={(n) => plural(n, "game")}
              />
            )
          }
        />
      )}
    </HomeCard>
  );
}
