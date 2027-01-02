import { useId, useState, type ReactNode } from "react";
import { useDialogExit } from "@/hooks/useDialogExit";
import { toast } from "@/lib/app/toast";
import { AlertTriangle, ChevronDown, Pencil, Plus, Trash2, X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ThemedSelect } from "@/components/ui/field-controls";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useSaveSector, useSaveTradeJournal } from "@/hooks/useTrades";
import { formatMoney, formatPct, instrumentLabel, type TradeEvent, type TradeGrade, type TradeJournal } from "@/lib/trades/trades";
import type { Position } from "@/lib/trades/tradeLedger";
import { tradeFeedbackInput } from "@/lib/trades/ledgerAi";
import { draftJournal, journalDraft, type JournalDraft } from "./journalDraft";
import { TradeFeedback } from "./LedgerAi";
import { EmailLink, FeedbackButton } from "./shared";
import { dateTime, pnlClass, qtyLabel } from "./format";

const GRADES: TradeGrade[] = ["A", "B", "C", "D", "F"];


export function TagInput({ tags, onChange, suggestions }: { tags: string[]; onChange: (tags: string[]) => void; suggestions: string[] }) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const tag = raw.trim().slice(0, 40);
    if (tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase()) && tags.length < 20) onChange([...tags, tag]);
    setDraft("");
  };
  const matches = suggestions.filter((s) => !tags.includes(s) && s.toLowerCase().includes(draft.trim().toLowerCase())).slice(0, 8);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
            {t}
            <IconButton icon={X} label={`Remove tag ${t}`} variant="ghost" small onClick={() => onChange(tags.filter((x) => x !== t))} />
          </span>
        ))}
      </div>
      <Input
        id={id}
        aria-label="Add a tag"
        value={draft}
        placeholder="Add a tag and press Enter"
        maxLength={40}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && tags.length) onChange(tags.slice(0, -1));
        }}
      />
      {matches.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Tag suggestions">
          {matches.map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-border/60 px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground hover:border-primary/60 transition-colors">
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SuggestInput({ id, value, onChange, suggestions, placeholder, maxLength }: { id: string; value: string; onChange: (v: string) => void; suggestions: string[]; placeholder?: string; maxLength: number }) {
  const q = value.trim().toLowerCase();
  const matches = suggestions.filter((s) => s.toLowerCase() !== q && s.toLowerCase().includes(q)).slice(0, 6);
  return (
    <div className="space-y-1.5">
      <Input id={id} value={value} maxLength={maxLength} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {matches.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Suggestions">
          {matches.map((s) => (
            <button key={s} type="button" onClick={() => onChange(s)} className="rounded-full border border-border/60 px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground hover:border-primary/60 transition-colors">
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const EVENT_OPTIONS = [
  { value: "", label: "Normal day" },
  { value: "cpi", label: "CPI" },
  { value: "fomc", label: "FOMC" },
  { value: "earnings", label: "Earnings" },
  { value: "other", label: "Other event" },
];

const STYLE_OPTIONS = [
  { value: "", label: "Not set" },
  { value: "trade", label: "Short-term trade" },
  { value: "investment", label: "Long-term investment" },
];

function NumField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <NumberInput id={id} step="any" min="0" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function JournalFields({
  value: d,
  onChange,
  suggestions,
  setups,
  execution = true,
  extra,
}: {
  value: JournalDraft;
  onChange: (d: JournalDraft) => void;
  suggestions: string[];
  setups: string[];
  execution?: boolean;
  extra?: ReactNode;
}) {
  const id = useId();
  const set = <K extends keyof JournalDraft>(key: K, v: JournalDraft[K]) => onChange({ ...d, [key]: v });
  const [more, setMore] = useState(!!(d.plannedEntry || d.mae || d.mfe || d.eventDay || d.setup || d.style));

  return (
    <>
      <section className="space-y-3">
        <h3 className="text-xs text-muted-foreground uppercase tracking-widest">Plan</h3>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-thesis`} className="text-xs text-muted-foreground">
            Thesis
          </Label>
          <Textarea id={`${id}-thesis`} rows={3} maxLength={5000} value={d.thesis} onChange={(e) => set("thesis", e.target.value)} placeholder="Why this trade, and what would prove you wrong?" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-target`} className="text-xs text-muted-foreground">
              Target price
            </Label>
            <NumberInput id={`${id}-target`} step="any" value={d.target} onChange={(e) => set("target", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-stop`} className="text-xs text-muted-foreground">
              Stop price
            </Label>
            <NumberInput id={`${id}-stop`} step="any" value={d.stop} onChange={(e) => set("stop", e.target.value)} />
          </div>
        </div>
      </section>
      <section className="space-y-3">
        <h3 className="text-xs text-muted-foreground uppercase tracking-widest">Review</h3>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-review`} className="text-xs text-muted-foreground">
            Reflection
          </Label>
          <Textarea id={`${id}-review`} rows={3} maxLength={5000} value={d.review} onChange={(e) => set("review", e.target.value)} placeholder="What happened, and what would you do again?" />
        </div>
        <div className="flex items-center gap-3">
          <Switch id={`${id}-rules`} checked={d.followed} onCheckedChange={(v) => onChange({ ...d, followed: v, followedSet: true })} />
          <Label htmlFor={`${id}-rules`} className="text-sm">
            I followed my rules
          </Label>
        </div>
        <div className="space-y-1.5">
          <p id={`${id}-grade`} className="text-xs text-muted-foreground">
            Grade
          </p>
          <div role="radiogroup" aria-labelledby={`${id}-grade`} className="flex gap-1.5">
            {GRADES.map((g) => (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={d.grade === g}
                onClick={() => set("grade", d.grade === g ? undefined : g)}
                className={`h-8 w-8 rounded-lg text-sm font-semibold transition-colors ${d.grade === g ? "bg-primary text-primary-foreground" : "bg-secondary/50 text-muted-foreground hover:text-foreground"}`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Tags</p>
          <TagInput tags={d.tags} onChange={(tags) => set("tags", tags)} suggestions={suggestions} />
        </div>
      </section>
      <section className="space-y-3">
        <button
          type="button"
          aria-expanded={more}
          aria-controls={`${id}-more`}
          onClick={() => setMore((m) => !m)}
          className="flex items-center gap-1 text-xs text-muted-foreground uppercase tracking-widest hover:text-foreground"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${more ? "" : "-rotate-90"}`} aria-hidden /> More
        </button>
        {more && (
          <div id={`${id}-more`} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5 min-w-0">
                <Label htmlFor={`${id}-setup`} className="text-xs text-muted-foreground">
                  Setup or strategy
                </Label>
                <SuggestInput id={`${id}-setup`} value={d.setup} onChange={(v) => set("setup", v)} suggestions={setups} placeholder="e.g. Breakout" maxLength={40} />
              </div>
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs text-muted-foreground">Holding style</p>
                <ThemedSelect aria-label="Holding style" value={d.style} onChange={(v) => set("style", v as JournalDraft["style"])} options={STYLE_OPTIONS} />
              </div>
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs text-muted-foreground">Event day</p>
                <ThemedSelect aria-label="Event day" value={d.eventDay} onChange={(v) => set("eventDay", v as JournalDraft["eventDay"])} options={EVENT_OPTIONS} />
              </div>
              {execution && <NumField id={`${id}-planned`} label="Planned entry price" value={d.plannedEntry} onChange={(v) => set("plannedEntry", v)} />}
              {execution && <NumField id={`${id}-mae`} label="Worst price before exit (MAE)" value={d.mae} onChange={(v) => set("mae", v)} />}
              {execution && <NumField id={`${id}-mfe`} label="Best price before exit (MFE)" value={d.mfe} onChange={(v) => set("mfe", v)} />}
            </div>
            {extra}
          </div>
        )}
      </section>
    </>
  );
}

function Journal({ position, journal, suggestions, setups, sector }: { position: Position; journal?: TradeJournal; suggestions: string[]; setups: string[]; sector?: string }) {
  const id = useId();
  const save = useSaveTradeJournal();
  const saveSector = useSaveSector();
  const [draft, setDraft] = useState(() => journalDraft(journal));
  const [sectorText, setSectorText] = useState(sector ?? "");
  const [saved, setSaved] = useState(false);

  const persist = (value: JournalDraft) =>
    new Promise<boolean>((resolve) => {
      const fail = (err: Error) => {
        toast.error("Could not save the journal", { description: err.message });
        resolve(false);
      };
      const done = () => {
        setSaved(true);
        setTimeout(() => setSaved(false), 1800);
        resolve(true);
      };
      const next = sectorText.trim();
      const sectorChanged = next !== (sector ?? "");
      save.mutate(
        { positionId: position.id, journal: draftJournal(value) },
        {
          onSuccess: () => (sectorChanged ? saveSector.mutate({ symbol: position.symbol, sector: next }, { onSuccess: done, onError: fail }) : done()),
          onError: fail,
        },
      );
    });

  const submit = () => void persist(draft);

  const saveFeedback = async (text: string | null) => {
    const feedback = { aiFeedback: text ?? undefined, aiFeedbackAt: text ? new Date().toISOString() : undefined };
    const ok = await persist({ ...draft, ...feedback });
    if (ok) setDraft((d) => ({ ...d, ...feedback }));
    return ok;
  };

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <JournalFields
        value={draft}
        onChange={setDraft}
        suggestions={suggestions}
        setups={setups}
        extra={
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-sector`} className="text-xs text-muted-foreground">
              Sector for {position.symbol} (all its trades)
            </Label>
            <Input id={`${id}-sector`} value={sectorText} maxLength={60} placeholder="Unassigned" onChange={(e) => setSectorText(e.target.value)} />
          </div>
        }
      />
      <TradeFeedback build={(ai) => tradeFeedbackInput(ai, position, draftJournal(draft))} saved={draft.aiFeedback} savedAt={draft.aiFeedbackAt} onSave={saveFeedback} />
      <div className="flex justify-end">
        <FeedbackButton type="submit" pending={save.isPending || saveSector.isPending} done={saved} doneLabel="Journal saved">
          Save journal
        </FeedbackButton>
      </div>
    </form>
  );
}

export function PositionDialog({
  position,
  journal,
  suggestions,
  setups,
  sector,
  onClose,
  onEdit,
  onDelete,
  onAddMissing,
}: {
  position: Position;
  journal?: TradeJournal;
  suggestions: string[];
  setups: string[];
  sector?: string;
  onClose: () => void;
  onEdit: (event: TradeEvent) => void;
  onDelete: (event: TradeEvent) => void;
  onAddMissing: (position: Position) => void;
}) {
  const open = position.status === "open";
  const [shown, close] = useDialogExit(onClose);
  return (
    <Dialog open={shown} onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {instrumentLabel(position)} <span className="text-sm font-normal text-muted-foreground">{position.account}</span>
          </DialogTitle>
          <DialogDescription>
            {position.direction === "short" ? "Short" : "Long"} · {open ? "open" : position.status} · {position.currency}
          </DialogDescription>
        </DialogHeader>

        {position.incomplete && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-400">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden />
            <span className="flex-1 min-w-0">
              {qtyLabel(position.unmatchedQty)} sold with no matching buy in your email history, so its profit is left out of the totals.
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => onAddMissing(position)}>
              <Plus /> Add the missing buy
            </Button>
          </div>
        )}

        {!position.incomplete && !open && (
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Realized P/L</dt>
              <dd data-private className={`font-semibold tabular-nums ${pnlClass(position.realizedPnl)}`}>
                {formatMoney(position.realizedPnl, position.currency, true)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Return</dt>
              <dd className={`font-semibold tabular-nums ${pnlClass(position.pnlPct)}`}>{formatPct(position.pnlPct, true)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Held</dt>
              <dd className="font-semibold tabular-nums">{position.holdDays}d</dd>
            </div>
          </dl>
        )}

        <Journal position={position} journal={journal} suggestions={suggestions} setups={setups} sector={sector} />

        <section className="space-y-2">
          <h3 className="text-xs text-muted-foreground uppercase tracking-widest">Fills</h3>
          <div className="overflow-x-auto scrollbar-thin rounded-lg border border-border/60">
            <table className="w-full min-w-[34rem] text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Side</th>
                  <th className="px-3 py-2 font-medium text-right">Qty</th>
                  <th className="px-3 py-2 font-medium text-right">Price</th>
                  <th className="px-3 py-2 font-medium text-right">Total</th>
                  <th className="px-3 py-2 font-medium">Email</th>
                  <th className="px-3 py-2 font-medium text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {position.events.map((e) => (
                  <tr key={e.id} className="border-t border-border/40">
                    <td className="px-3 py-2 whitespace-nowrap">{dateTime(e.time)}</td>
                    <td className="px-3 py-2 capitalize">{e.side}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{qtyLabel(e.quantity)}</td>
                    <td data-private className="px-3 py-2 text-right tabular-nums">
                      {e.price === undefined ? "-" : formatMoney(e.price, e.currency)}
                    </td>
                    <td data-private className="px-3 py-2 text-right tabular-nums">
                      {e.total === undefined ? "-" : formatMoney(e.total, e.currency)}
                    </td>
                    <td className="px-3 py-2">
                      <EmailLink url={e.url} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <IconButton icon={Pencil} label="Edit this fill" variant="ghost" small onClick={() => onEdit(e)} />
                        <IconButton icon={Trash2} label="Delete this fill" variant="ghost" small danger onClick={() => onDelete(e)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

      </DialogContent>
    </Dialog>
  );
}
