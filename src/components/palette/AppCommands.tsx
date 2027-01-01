import { useSyncExternalStore } from "react";
import { fun } from "@/lib/portal/funStore";
import { portal } from "@/lib/portal/portalStore";
import type { TabId } from "@/components/layout/Navigation";
import { CommandGroup } from "@/components/ui/command";
import { AppWindow, Gamepad2 } from "lucide-react";
import { LineItem } from "@/components/palette/parts";

export function AppCommands({ on, onNavigate }: { on: (id: TabId) => boolean; onNavigate: (tab: TabId) => void }) {
  const portalApps = useSyncExternalStore(portal.subscribe, portal.getState).apps;
  const games = useSyncExternalStore(fun.subscribe, fun.getState).games;
  if (!(on("portal") || on("fun")) || (portalApps.length === 0 && games.length === 0)) return null;
  return (
    <CommandGroup heading="Apps and games">
      {on("portal") &&
        portalApps.map((app) => (
          <LineItem
            key={app.id}
            value={`portal app ${app.id} ${app.name}`}
            onSelect={() => {
              portal.setActive(app.id);
              onNavigate("portal");
            }}
            icon={AppWindow}
            title={app.name}
            hint="The Portal"
          />
        ))}
      {on("fun") &&
        games.map((game) => (
          <LineItem
            key={game.id}
            value={`arcade game ${game.id} ${game.name}`}
            onSelect={() => {
              fun.setActive(game.id);
              onNavigate("fun");
            }}
            icon={Gamepad2}
            title={game.name}
            hint="The Arcade"
          />
        ))}
    </CommandGroup>
  );
}
