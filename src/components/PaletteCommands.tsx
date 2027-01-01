import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CandlestickChart } from "lucide-react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { useTrades } from "@/hooks/useTrades";
import { appUi } from "@/lib/app/appUi";
import { fuzzyRank } from "@/lib/search/fuzzy";
import { mailWasConnected } from "@/lib/mail/mail";
import { usesSidecar } from "@/lib/native/platform";
import { buildLedger } from "@/lib/trades/tradeLedger";
import { instrumentLabel } from "@/lib/trades/trades";
import { toLocalDateStr } from "@/lib/utils";

interface Props {
  text: string;
  itemClass: string;
  onNavigate: () => void;
}

const LIMIT = 5;

export function TradeCommands({ text, itemClass, onNavigate }: Props) {
  const trades = useTrades(!usesSidecar() || mailWasConnected());
  const positions = useMemo(
    () => (trades.data ? buildLedger(trades.data.events, toLocalDateStr()).positions.sort((a, b) => b.openedAt.localeCompare(a.openedAt)) : []),
    [trades.data],
  );
  const label = (p: (typeof positions)[number]) => `${instrumentLabel(p)} ${p.account} ${p.direction} ${p.status}`;
  const matched = fuzzyRank(text, positions, label).slice(0, LIMIT);
  if (matched.length === 0) return null;

  return (
    <CommandGroup heading="The Ledger">
      {matched.map((p) => (
        <CommandItem key={p.id} value={`trade ${p.id} ${label(p)}`} onSelect={onNavigate} className={itemClass}>
          <div className="search-overlay-icon-alt flex items-center justify-center w-8 h-8 rounded-lg shrink-0">
            <CandlestickChart className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0" data-private>
            <p className="text-sm font-medium truncate">{instrumentLabel(p)}</p>
            <p className="text-xs text-muted-foreground truncate">
              {p.direction} · {p.status} · opened {p.openedAt.slice(0, 10)}
            </p>
          </div>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
