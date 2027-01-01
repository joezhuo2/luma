import { useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Check, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DateField, ThemedSelect } from "@/components/ui/field-controls";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { useDialogExit } from "@/hooks/useDialogExit";
import { useAddMissedTrade, useDeleteMissedTrade, useUpdateMissedTrade } from "@/hooks/useTrades";
import type { ResultUnit } from "@/lib/settings/ledgerSettings";
import type { AiProvider } from "@/lib/ai/ai";
import { missedFeedbackInput } from "@/lib/trades/ledgerAi";
import { formatMoney, type MissedKind, type MissedTrade, type MissedTradeInput, type TradeCurrency } from "@/lib/trades/trades";
import { missedPnl, missedR } from "@/lib/trades/tradeStats";
import { toLocalDateStr } from "@/lib/utils";
import { JournalFields } from "./PositionDialog";
import { MISSED_KIND_LABEL, draftJournal, journalDraft, type JournalDraft } from "./journalDraft";
import { TradeFeedback } from "./LedgerAi";
import { DataTable, Empty, FeedbackButton, Td, Th } from "./shared";
import { pnlClass, qtyLabel, rLabel, shortDate } from "./format";

export function NotTakenBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded border border-sky-400/40 px-1 text-[11px] uppercase tracking-wide text-sky-400 whitespace-nowrap">
      <EyeOff className="w-3 h-3" aria-hidden /> Not taken
    </span>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5 min-w-0">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

const day = (iso: string) => shortDate(`${iso}T12:00:00`);

function MissedTradeDialog({ trade, accounts, suggestions, setups, onClose }: { trade?: MissedTrade; accounts: string[]; suggestions: string[]; setups: string[]; onClose: () => void }) {
  const id = useId();
  const [open, close] = useDialogExit(onClose);
  const add = useAddMissedTrade();
  const update = useUpdateMissedTrade();
  const [kind, setKind] = useState<MissedKind>(trade?.kind ?? "skipped");
  const [symbol, setSymbol] = useState(trade?.symbol ?? "");
  const [side, setSide] = useState<"buy" | "sell">(trade?.side ?? "buy");
  const [quantity, setQuantity] = useState(trade ? String(trade.quantity) : "");
  const [entry, setEntry] = useState(trade ? String(trade.entryPrice) : "");
  const [exit, setExit] = useState(trade?.exitPrice === undefined ? "" : String(trade.exitPrice));
  const [currency, setCurrency] = useState<TradeCurrency>(trade?.currency ?? "USD");
  const [account, setAccount] = useState(trade?.account ?? "");
  const [enteredAt, setEnteredAt] = useState(trade?.enteredAt ?? toLocalDateStr());
  const [exitedAt, setExitedAt] = useState(trade?.exitedAt ?? "");
  const [journal, setJournal] = useState(() => journalDraft(trade?.journal));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const build = (draft: JournalDraft): MissedTradeInput | string => {
    const qty = Number(quantity);
    const entryN = Number(entry);
    const exitN = exit.trim() === "" ? undefined : Number(exit);
    if (!symbol.trim()) return "Enter a symbol.";
    if (!(qty > 0)) return "Quantity must be above zero.";
    if (!(entryN > 0)) return "Enter the price you would have entered at.";
    if (exitN !== undefined && !(exitN >= 0)) return "The exit price must be a number.";
    if (!enteredAt) return "Pick the entry date.";
    if (exitedAt && exitedAt < enteredAt) return "The exit date cannot be before the entry date.";
    return {
      taken: false as const,
      kind,
      symbol: symbol.trim().toUpperCase(),
      side,
      quantity: qty,
      entryPrice: entryN,
      exitPrice: exitN,
      currency,
      account: account || undefined,
      enteredAt,
      exitedAt: exitN === undefined ? undefined : exitedAt || undefined,
      journal: draftJournal(draft),
    };
  };

  const feedbackInput = (ai: { provider: AiProvider; model: string }) => {
    const body = build(journal);
    if (typeof body === "string") {
      setError(body);
      return null;
    }
    setError(null);
    return missedFeedbackInput(ai, { ...body, id: trade?.id ?? "draft", updatedAt: "" }, toLocalDateStr());
  };

  const saveFeedback = (text: string | null) => {
    const feedback = { aiFeedback: text ?? undefined, aiFeedbackAt: text ? new Date().toISOString() : undefined };
    const next = { ...journal, ...feedback };
    if (!trade) {
      setJournal(next);
      return Promise.resolve(true);
    }
    const body = build(next);
    if (typeof body === "string") {
      setError(body);
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) =>
      update.mutate(
        { ...body, id: trade.id },
        {
          onSuccess: () => {
            setJournal((d) => ({ ...d, ...feedback }));
            toast.success(text ? "AI feedback saved" : "AI feedback removed");
            resolve(true);
          },
          onError: (err) => {
            setError(err.message);
            resolve(false);
          },
        },
      ),
    );
  };

  const submit = () => {
    const body = build(journal);
    if (typeof body === "string") return setError(body);
    const finish = () => {
      setDone(true);
      setTimeout(close, 800);
    };
    const fail = (err: Error) => setError(err.message);
    if (trade) update.mutate({ ...body, id: trade.id }, { onSuccess: finish, onError: fail });
    else add.mutate(body, { onSuccess: finish, onError: fail });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {trade ? "Edit trade not taken" : "Log a trade not taken"} <NotTakenBadge />
          </DialogTitle>
          <DialogDescription>A paper trade for reflection. It stays out of your real P/L, positions, ACB and exposure.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Kind">
              <ThemedSelect
                aria-label="Kind"
                value={kind}
                onChange={(v) => setKind(v as MissedKind)}
                options={[
                  { value: "skipped", label: MISSED_KIND_LABEL.skipped },
                  { value: "gut", label: MISSED_KIND_LABEL.gut },
                ]}
              />
            </Field>
            <Field label="Symbol" htmlFor={`${id}-symbol`}>
              <Input id={`${id}-symbol`} value={symbol} maxLength={20} onChange={(e) => setSymbol(e.target.value)} placeholder="NVDA" autoFocus />
            </Field>
            <Field label="Side">
              <ThemedSelect
                aria-label="Side"
                value={side}
                onChange={(v) => setSide(v as "buy" | "sell")}
                options={[
                  { value: "buy", label: "Buy (long)" },
                  { value: "sell", label: "Sell (short)" },
                ]}
              />
            </Field>
            <Field label="Shares" htmlFor={`${id}-qty`}>
              <NumberInput id={`${id}-qty`} step="any" min="0" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
            <Field label="Entry price" htmlFor={`${id}-entry`}>
              <NumberInput id={`${id}-entry`} step="any" min="0" value={entry} onChange={(e) => setEntry(e.target.value)} />
            </Field>
            <Field label="Exit price (blank if still open)" htmlFor={`${id}-exit`}>
              <NumberInput id={`${id}-exit`} step="any" min="0" value={exit} onChange={(e) => setExit(e.target.value)} />
            </Field>
            <Field label="Entry date">
              <DateField aria-label="Entry date" value={enteredAt} onChange={setEnteredAt} />
            </Field>
            <Field label="Exit date">
              <DateField aria-label="Exit date" value={exitedAt} min={enteredAt} clearable onChange={setExitedAt} />
            </Field>
            <Field label="Currency">
              <ThemedSelect
                aria-label="Currency"
                value={currency}
                onChange={(v) => setCurrency(v as TradeCurrency)}
                options={[
                  { value: "USD", label: "USD" },
                  { value: "CAD", label: "CAD" },
                ]}
              />
            </Field>
            <Field label="Account (optional)">
              <ThemedSelect aria-label="Account" value={account} onChange={setAccount} options={[{ value: "", label: "None" }, ...accounts.map((a) => ({ value: a, label: a }))]} />
            </Field>
          </div>
          <JournalFields value={journal} onChange={setJournal} suggestions={suggestions} setups={setups} execution={false} />
          <TradeFeedback build={feedbackInput} saved={journal.aiFeedback} savedAt={journal.aiFeedbackAt} onSave={saveFeedback} saveLabel={trade ? "Save to journal" : "Keep with this trade"} />
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <FeedbackButton type="submit" pending={add.isPending || update.isPending} done={done} doneLabel="Saved">
              {trade ? "Save changes" : "Log trade"}
            </FeedbackButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MissedTrades({
  rows,
  accounts,
  suggestions,
  setups,
  unit,
  searching,
}: {
  rows: MissedTrade[];
  accounts: string[];
  suggestions: string[];
  setups: string[];
  unit: ResultUnit;
  searching: boolean;
}) {
  const remove = useDeleteMissedTrade();
  const [editing, setEditing] = useState<{ trade?: MissedTrade } | null>(null);
  const [deleting, setDeleting] = useState<MissedTrade | null>(null);
  const sorted = [...rows].sort((a, b) => b.enteredAt.localeCompare(a.enteredAt));

  const confirmDelete = () => {
    if (!deleting) return;
    const trade = deleting;
    setDeleting(null);
    remove.mutate(trade.id, {
      onSuccess: () => toast.success("Trade not taken deleted"),
      onError: (err) => toast.error("Could not delete it", { description: err.message }),
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3">
        <p className="text-xs text-muted-foreground">Setups you skipped or passed on. Their would-be results never count toward your real P/L.</p>
        <Button type="button" size="sm" onClick={() => setEditing({})}>
          <Plus /> Log a trade not taken
        </Button>
      </div>
      {sorted.length === 0 ? (
        <Empty>{searching ? "No trades not taken match this search." : "No trades not taken yet."}</Empty>
      ) : (
        <DataTable
          head={
            <>
              <Th>Instrument</Th>
              <Th>Kind</Th>
              <Th>Entered → exited</Th>
              <Th right>Qty</Th>
              <Th right>Entry → exit</Th>
              <Th right>{unit === "r" ? "Would-be R" : "Would-be P/L"}</Th>
              <Th right>{unit === "r" ? "P/L" : "R"}</Th>
              <Th hide>Grade</Th>
              <Th hide>Rules</Th>
              <Th sr="Actions" />
            </>
          }
        >
          {sorted.map((m) => {
            const pnl = missedPnl(m);
            const r = missedR(m);
            const money = pnl === null ? "Open" : formatMoney(pnl, m.currency, true);
            const rText = r === null ? (pnl === null ? "-" : "No stop") : rLabel(r);
            return (
              <tr key={m.id} className="border-t border-border/40 hover:bg-primary/5 transition-colors cursor-pointer" onClick={() => setEditing({ trade: m })}>
                <Td>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{m.symbol}</span>
                    <NotTakenBadge />
                  </div>
                </Td>
                <Td className="text-muted-foreground">{MISSED_KIND_LABEL[m.kind]}</Td>
                <Td>
                  {day(m.enteredAt)}
                  {m.exitedAt && ` → ${day(m.exitedAt)}`}
                </Td>
                <Td right>
                  {m.side === "sell" ? "-" : ""}
                  {qtyLabel(m.quantity)}
                </Td>
                <Td right>
                  <span data-private>
                    {formatMoney(m.entryPrice, m.currency)} → {m.exitPrice === undefined ? "-" : formatMoney(m.exitPrice, m.currency)}
                  </span>
                </Td>
                <Td right className={`font-semibold ${pnlClass(unit === "r" ? (r ?? 0) : (pnl ?? 0))}`}>
                  <span data-private>{unit === "r" ? rText : money}</span>
                </Td>
                <Td right className="text-muted-foreground">
                  <span data-private>{unit === "r" ? money : rText}</span>
                </Td>
                <Td hide className="font-semibold">{m.journal.grade}</Td>
                <Td hide>
                  {m.journal.followedRules && (
                    <span role="img" aria-label="Followed rules" className="inline-flex text-accent">
                      <Check className="w-3.5 h-3.5" aria-hidden />
                    </span>
                  )}
                </Td>
                <Td>
                  <div className="flex justify-end gap-1">
                    <IconButton
                      icon={Pencil}
                      label={`Edit the ${m.symbol} trade not taken`}
                      variant="ghost"
                      small
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing({ trade: m });
                      }}
                    />
                    <IconButton
                      icon={Trash2}
                      label={`Delete the ${m.symbol} trade not taken`}
                      variant="ghost"
                      small
                      danger
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleting(m);
                      }}
                    />
                  </div>
                </Td>
              </tr>
            );
          })}
        </DataTable>
      )}
      {editing && <MissedTradeDialog trade={editing.trade} accounts={accounts} suggestions={suggestions} setups={setups} onClose={() => setEditing(null)} />}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this trade not taken?</AlertDialogTitle>
            <AlertDialogDescription>{deleting && `${deleting.side === "buy" ? "Buy" : "Sell"} ${qtyLabel(deleting.quantity)} ${deleting.symbol} on ${day(deleting.enteredAt)}`}. This removes it and its notes.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className={buttonVariants({ variant: "destructive" })}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
