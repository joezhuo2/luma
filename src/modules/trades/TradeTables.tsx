import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Check, NotebookPen, Pencil, Trash2 } from "lucide-react";
import { ItemNoteLink } from "@/components/ItemNoteLink";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UnreadDot } from "@/components/ui/unread-dot";
import { isUnreadFill } from "@/lib/ledgerRead";
import type { ResultUnit } from "@/lib/ledgerSettings";
import { fxSummary, tagStats, type Position } from "@/lib/tradeLedger";
import { formatMoney, formatPct, instrumentLabel, type TradeEvent, type TradeJournal, type TradesData } from "@/lib/trades";
import { rMultiple } from "@/lib/tradeStats";
import { DataTable, EmailLink, Empty, Td, Th } from "./shared";
import { dateTime, pnlClass, qtyLabel, rLabel, shortDate } from "./format";

const ORDER_PAGE = 50;

const daysUntil = (expiry: string, today: string) => Math.round((new Date(`${expiry}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000);

function SuperficialBadge() {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex items-center gap-1 rounded border border-amber-400/40 px-1 text-[11px] uppercase tracking-wide text-amber-400">
          <AlertTriangle className="w-3 h-3" aria-hidden /> Superficial loss
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">
        You bought the same security within 30 days of this sale, so the CRA may deny the loss. This is an approximation; confirm with a tax professional.
      </TooltipContent>
    </Tooltip>
  );
}

function TagChips({ tags }: { tags: string[] }) {
  return (
    <>
      {tags.map((t) => (
        <span key={t} className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
          {t}
        </span>
      ))}
    </>
  );
}

function PositionName({ p, onOpen, journal, cutoff }: { p: Position; onOpen: (p: Position) => void; journal?: TradeJournal; cutoff: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={() => onOpen(p)} className="font-medium text-left hover:text-primary focus-visible:outline-none focus-visible:underline">
        {instrumentLabel(p)}
      </button>
      <UnreadDot label="New fill" unread={p.events.some((e) => isUnreadFill(e, cutoff))} />
      {journal && <NotebookPen className="w-3 h-3 text-primary shrink-0" aria-label="Has journal notes" />}
    </div>
  );
}

function NotesButton({ p, journal, onOpen }: { p: Position; journal?: TradeJournal; onOpen: (p: Position) => void }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="h-7 px-2 text-xs whitespace-nowrap"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(p);
      }}
    >
      <NotebookPen className={journal ? "text-primary" : undefined} /> {journal ? "Edit notes" : "Add notes"}
    </Button>
  );
}

function JournalCells({ journal }: { journal?: TradeJournal }) {
  return (
    <>
      <Td hide className="font-semibold">{journal?.grade}</Td>
      <Td hide>
        {journal?.followedRules && (
          <span role="img" aria-label="Followed rules" className="inline-flex text-accent">
            <Check className="w-3.5 h-3.5" aria-hidden />
          </span>
        )}
      </Td>
    </>
  );
}

export function ClosedTable({ rows, cutoff, journal, unit, onOpen, onAddMissing }: { rows: Position[]; cutoff: number; journal: Record<string, TradeJournal>; unit: ResultUnit; onOpen: (p: Position) => void; onAddMissing: (p: Position) => void }) {
  const [sort, setSort] = useState<{ key: "date" | "pnl"; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const sorted = useMemo(() => {
    const value = (p: Position) => (sort.key === "pnl" ? (unit === "r" ? (rMultiple(p, journal[p.id]) ?? -Infinity) : p.realizedPnl) : (p.closedAt ?? p.openedAt));
    return [...rows].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, sort, unit, journal]);

  const sortHead = (key: "date" | "pnl", label: string, right?: boolean) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={`px-3 py-2.5 font-medium whitespace-nowrap ${right ? "text-right" : ""}`}>
      <button type="button" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp className="w-3 h-3" aria-hidden /> : <ArrowDown className="w-3 h-3" aria-hidden />)}
      </button>
    </th>
  );

  if (!rows.length) return <Empty>No closed trades match these filters.</Empty>;
  return (
    <DataTable
      head={
        <>
          <Th>Instrument</Th>
          <Th hide>Account</Th>
          {sortHead("date", "Opened → closed")}
          <Th right>Qty</Th>
          <Th right>Entry → exit</Th>
          {sortHead("pnl", unit === "r" ? "R" : "P/L", true)}
          <Th right>{unit === "r" ? "P/L" : "P/L %"}</Th>
          <Th>Status</Th>
          <Th hide>Grade</Th>
          <Th hide>Rules</Th>
          <Th hide>Tags</Th>
          <Th>Notes</Th>
        </>
      }
    >
      {sorted.map((p) => {
        const j = journal[p.id];
        const r = unit === "r" ? rMultiple(p, j) : null;
        return (
          <tr key={p.id} onClick={() => onOpen(p)} className="border-t border-border/40 hover:bg-primary/5 transition-colors cursor-pointer">
            <Td>
              <PositionName p={p} onOpen={onOpen} journal={j} cutoff={cutoff} />
            </Td>
            <Td hide className="text-muted-foreground">{p.account}</Td>
            <Td>
              {shortDate(p.openedAt)}
              {p.closedAt && ` → ${shortDate(p.closedAt)}`}
            </Td>
            <Td right>{qtyLabel(p.maxQuantity)}</Td>
            <Td right>
              <span data-private>
                {formatMoney(p.avgEntry, p.currency)} → {p.avgExit === undefined ? "-" : formatMoney(p.avgExit, p.currency)}
              </span>
            </Td>
            {p.incomplete ? (
              <td colSpan={2} className="px-3 py-2.5 text-right">
                <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={(e) => {
                    e.stopPropagation();
                    onAddMissing(p);
                  }}>
                  <AlertTriangle className="text-amber-400" /> Add the missing buy
                </Button>
              </td>
            ) : unit === "r" ? (
              <>
                <Td right className={`font-semibold ${r === null ? "text-muted-foreground" : pnlClass(r)}`}>
                  <span data-private>{r === null ? "No stop" : rLabel(r)}</span>
                </Td>
                <Td right className={pnlClass(p.realizedPnl)}>
                  <span data-private>{formatMoney(p.realizedPnl, p.currency, true)}</span>
                </Td>
              </>
            ) : (
              <>
                <Td right className={`font-semibold ${pnlClass(p.realizedPnl)}`}>
                  <span data-private>{formatMoney(p.realizedPnl, p.currency, true)}</span>
                </Td>
                <Td right className={pnlClass(p.pnlPct)}>
                  {formatPct(p.pnlPct, true)}
                </Td>
              </>
            )}
            <Td>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="capitalize">{p.status}</span>
                {p.superficialLoss && <SuperficialBadge />}
              </div>
            </Td>
            <JournalCells journal={j} />
            <Td hide>
              <div className="flex flex-wrap gap-1">
                <TagChips tags={j?.tags ?? []} />
              </div>
            </Td>
            <Td>
              <NotesButton p={p} journal={j} onOpen={onOpen} />
            </Td>
          </tr>
        );
      })}
    </DataTable>
  );
}

export function OpenTable({ rows, cutoff, journal, today, onOpen, searching }: { rows: Position[]; cutoff: number; journal: Record<string, TradeJournal>; today: string; onOpen: (p: Position) => void; searching: boolean }) {
  return (
    <div className="space-y-2">
      {rows.length === 0 ? (
        <Empty>{searching ? "No open positions match this search." : "No open positions."}</Empty>
      ) : (
        <DataTable
          head={
            <>
              <Th>Instrument</Th>
              <Th hide>Account</Th>
              <Th right>Qty</Th>
              <Th right>ACB / share</Th>
              <Th right>Cost basis</Th>
              <Th hide>Opened</Th>
              <Th right>Held</Th>
              <Th>Expiry</Th>
              <Th hide>Grade</Th>
              <Th hide>Rules</Th>
              <Th>Notes</Th>
            </>
          }
        >
          {rows.map((p) => {
            const left = p.option ? daysUntil(p.option.expiry, today) : null;
            return (
              <tr key={p.id} onClick={() => onOpen(p)} className="border-t border-border/40 hover:bg-primary/5 transition-colors cursor-pointer">
                <Td>
                  <PositionName p={p} onOpen={onOpen} journal={journal[p.id]} cutoff={cutoff} />
                </Td>
                <Td hide className="text-muted-foreground">{p.account}</Td>
                <Td right>
                  {p.direction === "short" ? "-" : ""}
                  {qtyLabel(p.quantity)}
                </Td>
                <Td right>
                  <span data-private>{formatMoney(p.acb, p.currency)}</span>
                </Td>
                <Td right>
                  <span data-private>{formatMoney(p.costBasis, p.currency)}</span>
                </Td>
                <Td hide>{shortDate(p.openedAt)}</Td>
                <Td right>{p.holdDays}d</Td>
                <Td>
                  {left === null ? "-" : left < 0 ? "Expired" : left === 0 ? "Expires today" : `${left}d left`}
                </Td>
                <JournalCells journal={journal[p.id]} />
                <Td>
                  <NotesButton p={p} journal={journal[p.id]} onOpen={onOpen} />
                </Td>
              </tr>
            );
          })}
        </DataTable>
      )}
      <p className="px-3 pb-3 text-xs text-muted-foreground">Unrealized P/L needs live prices — not tracked.</p>
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  filled: "bg-accent/10 text-accent",
  partial: "bg-amber-400/10 text-amber-400",
  cancelled: "bg-secondary text-muted-foreground",
  expired: "bg-secondary text-muted-foreground",
  rejected: "bg-red-400/10 text-red-400",
};

export function OrdersTable({ rows, cutoff, onEdit, onDelete }: { rows: TradeEvent[]; cutoff: number; onEdit?: (e: TradeEvent) => void; onDelete?: (e: TradeEvent) => void }) {
  const [shown, setShown] = useState(ORDER_PAGE);
  if (!rows.length) return <Empty>No orders yet.</Empty>;
  return (
    <div className="space-y-2">
      <DataTable
        head={
          <>
            <Th>Time</Th>
            <Th>Status</Th>
            <Th>Order</Th>
            <Th hide>Account</Th>
            <Th right>Qty</Th>
            <Th right>Price</Th>
            <Th right>Total</Th>
            <Th>Email</Th>
            <Th sr="Actions" />
          </>
        }
      >
        {rows.slice(0, shown).map((e) => (
          <tr key={e.id} className="border-t border-border/40">
            <Td>{dateTime(e.time)}</Td>
            <Td>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_TONE[e.status]}`}>{e.status}</span>
            </Td>
            <Td>
              <span className="capitalize">{e.side}</span>
              {e.effect && ` to ${e.effect}`} {instrumentLabel(e)} <UnreadDot label="New fill" unread={isUnreadFill(e, cutoff)} />
            </Td>
            <Td hide className="text-muted-foreground">{e.account}</Td>
            <Td right>
              {qtyLabel(e.quantity)}
              {e.orderedQuantity !== undefined && e.orderedQuantity !== e.quantity && ` of ${qtyLabel(e.orderedQuantity)}`}
            </Td>
            <Td right>
              <span data-private>{e.price === undefined ? "-" : formatMoney(e.price, e.currency)}</span>
            </Td>
            <Td right>
              <span data-private>{e.total === undefined ? "-" : formatMoney(e.total, e.currency)}</span>
            </Td>
            <Td>
              <EmailLink url={e.url} />
            </Td>
            <Td>
              <div className="flex justify-end gap-1">
                <ItemNoteLink kind="trade" itemId={e.id} title={`${e.side === "buy" ? "Buy" : "Sell"} ${e.symbol} · ${e.time.slice(0, 10)}`} />
                {onEdit && (
                  <button type="button" aria-label={`Edit the ${e.symbol} order`} onClick={() => onEdit(e)} className="p-1 text-muted-foreground hover:text-primary">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
                {onDelete && (
                  <button type="button" aria-label={`Delete the ${e.symbol} order`} onClick={() => onDelete(e)} className="p-1 text-muted-foreground hover:text-destructive">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </Td>
          </tr>
        ))}
      </DataTable>
      {rows.length > shown && (
        <Button type="button" variant="ghost" size="sm" className="mx-3 mb-3" onClick={() => setShown((n) => n + ORDER_PAGE)}>
          Show more ({rows.length - shown} left)
        </Button>
      )}
    </div>
  );
}

export function TagsTable({ closed, journal }: { closed: Position[]; journal: Record<string, TradeJournal> }) {
  const rows = useMemo(() => tagStats(closed, journal), [closed, journal]);
  if (!rows.length) return <Empty>Tag a trade in its journal to see which habits make or lose money.</Empty>;
  return (
    <DataTable
      head={
        <>
          <Th>Tag</Th>
          <Th right>Trades</Th>
          <Th right>Win rate</Th>
          <Th right>Total P/L</Th>
          <Th right>Avg %</Th>
        </>
      }
    >
      {rows.map((r) => (
        <tr key={r.tag} className="border-t border-border/40">
          <Td className="font-medium">{r.tag}</Td>
          <Td right>{r.count}</Td>
          <Td right>{Math.round(r.winRate)}%</Td>
          <Td right className={pnlClass(r.totalPnl)}>
            <span data-private>{r.totalPnl.toFixed(2)}</span>
          </Td>
          <Td right className={pnlClass(r.avgPct)}>
            {formatPct(r.avgPct, true)}
          </Td>
        </tr>
      ))}
    </DataTable>
  );
}

export function FxTable({ fx }: { fx: TradesData["fx"] }) {
  const summary = useMemo(() => fxSummary(fx), [fx]);
  if (!fx.length) return <Empty>No currency conversions found.</Empty>;
  const fees = Object.entries(summary.totalEstFee).filter(([, v]) => v > 0);
  return (
    <div className="space-y-2">
      <DataTable
        head={
          <>
            <Th>Time</Th>
            <Th hide>Account</Th>
            <Th right>Sent</Th>
            <Th right>Received</Th>
            <Th right>Rate</Th>
            <Th right>Est. fee</Th>
            <Th>Email</Th>
          </>
        }
      >
        {summary.conversions.map((c) => (
          <tr key={c.id} className="border-t border-border/40">
            <Td>{dateTime(c.time)}</Td>
            <Td hide className="text-muted-foreground">{c.account}</Td>
            <Td right>
              <span data-private>{formatMoney(c.fromAmount, c.fromCurrency)}</span>
            </Td>
            <Td right>
              <span data-private>{formatMoney(c.toAmount, c.toCurrency)}</span>
            </Td>
            <Td right>{c.rate.toFixed(4)}</Td>
            <Td right>
              <span data-private>{formatMoney(c.estFee, c.fromCurrency)}</span>
            </Td>
            <Td>
              <EmailLink url={c.url} />
            </Td>
          </tr>
        ))}
      </DataTable>
      <p className="px-3 pb-3 text-xs text-muted-foreground">
        Estimated fees assume the standard 1.5% rate (Plus and Premium pay less)
        {fees.length > 0 && (
          <>
            : <span data-private>{fees.map(([c, v]) => formatMoney(v, c as "USD" | "CAD")).join(" + ")}</span> in total
          </>
        )}
        .
      </p>
    </div>
  );
}
