import { NowSkeleton } from "@/components/ui/dashboard-skeletons";
import { lazy, type ReactNode, Suspense, useCallback, useMemo } from "react";
import { CardControls } from "@/components/cards/CardControls";
import { CardFrame } from "@/components/cards/CardFrame";
import { CardFailed } from "@/components/cards/CardBoundary";
import { CardGrid } from "@/components/cards/CardGrid";
import { PresetMenu } from "@/components/cards/PresetMenu";
import type { CardDef, CardField } from "@/components/cards/card";
import { lazyCard } from "@/components/cards/lazyCard";
import { DAY_CARD } from "@/components/day/card";
import OnboardingCard from "@/components/OnboardingCard";
import { appUi } from "@/lib/app/appUi";
import { pinId, usePageCards, usePins } from "@/lib/cards/cardPins";
import { useInstalledModules } from "@/lib/settings/installedModules";
import { MailWidget } from "@/modules/mail/MailWidget";
import { moduleById, type TabId } from "@/modules/registry";
import { TradesWidget } from "@/modules/trades/TradesWidget";
import { HOME_FIELDS, type HomeCardProps, LIST_FIELDS, PORTAL_FIELDS } from "./HomeCard";
import { ArcadeSpace, NebulaSpace, PortalSpace } from "./HomeSpaces";
import { Clock } from "./home/Clock";
import { WeatherWidget } from "./home/WeatherWidget";
import { ArchiveWidget } from "./home/ArchiveWidget";
import { TodayHorizon } from "./home/TodayHorizon";
import { EngineWidget } from "./home/EngineWidget";
import { VaultSticker } from "./home/VaultSticker";

const NowCard = lazy(() => import("./NowCard"));
const ObservatoryWidget = lazyCard(() => import("@/modules/observatory/ObservatoryWidget").then((m) => ({ default: m.ObservatoryWidget })));
const VoyageWidget = lazyCard(() => import("@/modules/jobs/VoyageWidget"));
const SignalWidget = lazyCard(() => import("@/modules/posts/SignalWidget"));

const HOME_CARDS: { id: string; module: TabId; label: string; settings?: readonly CardField[]; render: (props: HomeCardProps, onNavigate?: (tab: string) => void) => ReactNode }[] = [
  { id: "clock", module: "orbit", label: "The Orbit", settings: LIST_FIELDS, render: (p) => <Clock {...p} /> },
  { id: "weather", module: "weather", label: "The Atmosphere", render: (p) => <WeatherWidget {...p} /> },
  { id: "vault", module: "financials", label: "The Vault", render: (p) => <VaultSticker {...p} /> },
  { id: "engine", module: "tasks", label: "The Engine", render: (p) => <EngineWidget {...p} /> },
  { id: "horizon", module: "calendar", label: "The Horizon", render: (p) => <TodayHorizon {...p} /> },
  { id: "mail", module: "mail", label: "The Courier", render: (p) => <MailWidget {...p} /> },
  { id: "ledger", module: "trades", label: "The Ledger", render: (p) => <TradesWidget {...p} /> },
  { id: "voyage", module: "jobs", label: "The Voyage", render: (p) => <VoyageWidget {...p} /> },
  { id: "signal", module: "posts", label: "The Signal", render: (p) => <SignalWidget {...p} /> },
  {
    id: "observatory",
    module: "observatory",
    label: "The Observatory",
    render: (p, onNavigate) => (
      <ObservatoryWidget
        {...p}
        onDeepSky={() => {
          appUi.setObservatoryTarget({ view: "deepsky" });
          onNavigate?.("observatory");
        }}
      />
    ),
  },
  { id: "archive", module: "archive", label: "The Archive", render: (p) => <ArchiveWidget {...p} /> },
  { id: "nebula", module: "nebula", label: "The Nebula", render: (p) => <NebulaSpace {...p} /> },
  { id: "portal", module: "portal", label: "The Portal", settings: PORTAL_FIELDS, render: (p) => <PortalSpace {...p} /> },
  { id: "arcade", module: "fun", label: "The Arcade", settings: LIST_FIELDS, render: (p) => <ArcadeSpace {...p} /> },
];

const ONE = { w: 1, h: 1 };
const LOADING = <CardFrame loading />;

function FailedPin({ page, onRetry }: { page: TabId; onRetry: () => void }) {
  return (
    <CardFailed onRetry={onRetry}>Could not load this card from {moduleById[page].label}.</CardFailed>
  );
}

function useHomeCards(onNavigate?: (tab: string) => void): CardDef[] {
  const { uninstalled } = useInstalledModules();
  const pins = usePins();
  const live = useMemo(() => pins.filter((p) => !uninstalled.includes(p.page)), [pins, uninstalled]);
  const { loaded, retry } = usePageCards(live.map((p) => p.page));

  const own = useMemo(
    () =>
      HOME_CARDS.filter((c) => !uninstalled.includes(c.module)).map(({ id, module, label, settings = HOME_FIELDS, render }): CardDef => {
        const open = () => onNavigate?.(module);
        return {
          id,
          label,
          defaultSize: ONE,
          settings,
          onOpen: open,
          render: (props) => <Suspense fallback={LOADING}>{render({ ...props, onClick: open }, onNavigate)}</Suspense>,
        };
      }),
    [uninstalled, onNavigate],
  );

  const pinned = useMemo(
    () =>
      live.flatMap((pin): CardDef[] => {
        const cards = loaded[pin.page];
        const base = { id: pinId(pin), label: pin.label, defaultSize: pin.size, onOpen: () => onNavigate?.(pin.page) };
        if (!cards) return [{ ...base, render: () => LOADING }];
        if (cards === "failed") return [{ ...base, render: () => <FailedPin page={pin.page} onRetry={() => retry(pin.page)} /> }];
        const card = cards.find((c) => c.id === pin.id);
        return card ? [{ ...card, id: base.id, startHidden: false, onOpen: card.onOpen ?? base.onOpen }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, loaded, onNavigate],
  );

  return useMemo(() => [...own, DAY_CARD, ...pinned], [own, pinned]);
}

export default function HomePage({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { uninstalled } = useInstalledModules();
  const installed = useCallback((tab: string) => !uninstalled.includes(tab as TabId), [uninstalled]);
  const cards = useHomeCards(onNavigate);

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold">The Pulse</h1>
        <div className="flex items-center gap-2">
          <CardControls page="home" cards={cards} />
          <PresetMenu
            cards={cards}
            onManage={() => {
              appUi.setSettingsSection("home");
              onNavigate?.("settings");
            }}
          />
        </div>
      </header>
      <OnboardingCard onNavigate={onNavigate} />
      <Suspense fallback={<NowSkeleton />}>
        <NowCard installed={installed} onNavigate={onNavigate} />
      </Suspense>
      <CardGrid page="home" cards={cards} />
    </div>
  );
}
