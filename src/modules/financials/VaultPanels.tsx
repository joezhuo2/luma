import { useContext, useMemo, type ReactNode } from "react";
import { CalendarClock, ExternalLink, Gauge, Landmark, Pencil, Target, Trash2 } from "lucide-react";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Button } from "@/components/ui/button";
import { DateField, ThemedSelect } from "@/components/ui/field-controls";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";
import { useAppActions, useFinancialCategories } from "@/contexts/AppContext";
import { useBankStatus } from "@/hooks/useBanks";
import { useFinance, useFinanceActions } from "@/hooks/useFinance";
import {
  INTERVALS,
  accountBalances,
  budgetLines,
  cardPayments,
  categorise,
  goalProgress,
  money,
  monthlyCost,
  netWorth,
  netWorthTrend,
  type Account,
} from "@/lib/finance";
import { useBaseTransactions } from "@/lib/fx";
import { dueLabel } from "@/lib/mail";
import { upcomingBills } from "@/lib/mailPurchases";
import { openExternal } from "@/lib/platform";
import { addDays, cn, toLocalDateStr } from "@/lib/utils";
import { BankLinks } from "./BankLinks";
import { FIELD, ICON_BUTTON, useAccountOptions, useKnownSources, useMailItems } from "./shared";
import { NetWorthChart } from "./VaultCharts";
import { Figure, VaultFrame } from "./VaultFrame";
import { useKept, useOpenVault, VaultContext } from "./vaultView";

const AMBER = "hsl(38 92% 50%)";
const RED = "hsl(0 72% 51%)";
const EMPTY = "text-xs text-muted-foreground";

function Meter({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className="relative h-2 w-full overflow-hidden rounded-full bg-white/10"
    >
      <div className="absolute inset-0 transition-[clip-path] duration-500" style={{ clipPath: `inset(0 ${100 - ratio * 100}% 0 0)`, background: color }} />
    </div>
  );
}

const More = ({ count }: { count: number }) => (count > 0 ? <p className="text-xs tabular-nums text-muted-foreground">+{count} more</p> : null);

export function BudgetsCard({ w, h, settings }: CardProps) {
  const transactions = useBaseTransactions();
  const categories = useFinancialCategories();
  const lines = useMemo(() => {
    const all = budgetLines(transactions, categories, toLocalDateStr().slice(0, 7));
    return settings.order === "closest" ? all.sort((a, b) => b.ratio - a.ratio) : all;
  }, [transactions, categories, settings.order]);
  const max = Number(settings.items);
  const left = lines.reduce((sum, l) => sum + l.budget - l.spent, 0);

  return (
    <VaultFrame icon={Gauge}>
      {lines.length === 0 ? (
        <p className={EMPTY}>Set a monthly budget on a category in Categories to track it here.</p>
      ) : h === 1 ? (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <Figure label={left < 0 ? "over budget" : "left"} tone={left < 0 ? "text-red-400" : undefined}>
              {money(Math.abs(left))}
            </Figure>
          }
          label="Budgets"
          items={lines}
          row={(l) => (
            <CardLine key={l.id} end={<span data-private className={l.ratio >= 1 ? "text-red-400" : l.ratio >= 0.8 ? "text-amber-400" : undefined}>{`${money(l.spent)} of ${money(l.budget)}`}</span>}>
              {l.name}
            </CardLine>
          )}
        />
      ) : (
        <div className="space-y-3">
          <div className={cn("grid gap-x-6 gap-y-3", w === 2 && "grid-cols-2", w > 2 && "grid-cols-3")}>
            {lines.slice(0, max).map((l) => (
              <div key={l.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium truncate">{l.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0" data-private>
                    {money(l.spent)} of {money(l.budget)}
                  </span>
                </div>
                <Meter label={`${l.name} budget used`} value={l.spent} max={l.budget} color={l.ratio >= 1 ? RED : l.ratio >= 0.8 ? AMBER : l.color} />
              </div>
            ))}
          </div>
          <More count={lines.length - max} />
        </div>
      )}
    </VaultFrame>
  );
}

interface Coming {
  id: string;
  date: string;
  name: string;
  sub: string;
  amount: string | null;
  income?: boolean;
  actions?: ReactNode;
}

export function UpcomingCard({ w, h, settings }: CardProps) {
  const { recurring, rules, accounts } = useFinance();
  const transactions = useBaseTransactions();
  const { addTransaction } = useAppActions();
  const { skip } = useFinanceActions();
  const mailItems = useMailItems();
  const known = useKnownSources();
  const today = toLocalDateStr();
  const bills = useMemo(() => upcomingBills(mailItems ?? [], known), [mailItems, known]);
  const cards = useMemo(() => cardPayments(accounts, today), [accounts, today]);
  const balances = useMemo(() => accountBalances(accounts, transactions), [accounts, transactions]);
  const page = useContext(VaultContext);
  const open = useOpenVault("money");
  const manage = page?.manageRecurring ?? open;
  const cost = monthlyCost(recurring);

  const until = settings.within === "any" ? null : addDays(today, Number(settings.within));

  const rows: Coming[] = [
    ...(settings.recurring ? recurring : []).map((r): Coming => ({
      id: r.id,
      date: r.nextDate,
      name: r.name,
      sub: `${INTERVALS.find((i) => i.value === r.interval)?.label} · ${r.nextDate}`,
      amount: `${r.type === "income" ? "+" : "-"}$${r.amount.toFixed(2)}`,
      income: r.type === "income",
    })),
    ...(settings.bills ? bills : []).map((b): Coming => ({
      id: b.sourceId,
      date: b.dueDate,
      name: b.name,
      sub: dueLabel(b.dueDate, today),
      amount: b.amount === null ? null : money(b.amount),
      actions: (
        <>
          <button type="button" aria-label={`Open email for ${b.name}`} title="Open email" className={ICON_BUTTON} onClick={() => void openExternal(b.url)}>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          {b.amount !== null && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                const payment = b.payment(today);
                if (payment) void addTransaction({ ...payment, type: "expense", categoryId: categorise(b.name, rules, transactions) });
              }}
            >
              Log
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={() => void skip(b.sourceId)}>
            Dismiss
          </Button>
        </>
      ),
    })),
    ...(settings.cards ? cards : []).map(({ account, dueDate, days }): Coming => {
      const owed = -(balances.get(account.id) ?? 0);
      return { id: `card:${account.id}`, date: dueDate, name: account.name, sub: `Card payment · ${dueLabel(dueDate, today)}${days > 1 ? ` · in ${days} days` : ""}`, amount: owed > 0 ? money(owed) : null };
    }),
  ]
    .filter((r) => !until || r.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date));
  const max = Number(settings.items);

  return (
    <VaultFrame
      icon={CalendarClock}
      actions={
        manage && (
          <Button type="button" size="sm" variant="ghost" onClick={manage}>
            Manage
          </Button>
        )
      }
    >
      {rows.length === 0 ? (
        <p className={EMPTY}>{recurring.length + bills.length + cards.length ? "Nothing upcoming in the dates and kinds this card shows." : "Nothing upcoming. Add a recurring item or connect your mail."}</p>
      ) : h === 1 ? (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={<Figure label={<span data-private>{rows[0].name}</span>}>{rows[0].amount ?? dueLabel(rows[0].date, today)}</Figure>}
          label="Upcoming"
          items={w > 1 ? rows : rows.slice(1)}
          row={(r) => (
            <CardLine
              key={r.id}
              end={
                <>
                  {r.date.slice(5)}
                  {r.amount && (
                    <span data-private className="ml-2 font-semibold text-foreground">
                      {r.amount}
                    </span>
                  )}
                </>
              }
            >
              {r.name}
            </CardLine>
          )}
        />
      ) : (
        <div className="space-y-3">
          {recurring.length > 0 && settings.recurring && (
            <p className="text-xs text-muted-foreground">
              <span data-private className="font-semibold text-foreground">
                {money(cost)}
              </span>{" "}
              recurring costs per month
            </p>
          )}
          <ul className="space-y-2">
            {rows.slice(0, max).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-end gap-x-3 text-sm">
                <span className="min-w-0 flex-1 basis-32">
                  <span data-private className="block truncate font-medium">
                    {r.name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">{r.sub}</span>
                </span>
                {r.amount && (
                  <span data-private className={cn("font-semibold tabular-nums", r.income && "text-accent")}>
                    {r.amount}
                  </span>
                )}
                {r.actions && <span className="flex shrink-0 items-center gap-1">{r.actions}</span>}
              </li>
            ))}
          </ul>
          <More count={rows.length - max} />
        </div>
      )}
    </VaultFrame>
  );
}

const BLANK_ACCOUNT = { id: "", name: "", opening: "", card: false, dueDay: "" };
const CHART_PX = 120;

export function AccountsCard({ w, h, settings }: CardProps) {
  const { accounts } = useFinance();
  const transactions = useBaseTransactions();
  const { save, remove } = useFinanceActions();
  const { reloadData } = useAppActions();
  const banks = useBankStatus().data?.banks;
  const synced = (a: Account) => !!a.plaidItem && (banks ?? []).some((b) => b.id === a.plaidItem);
  const [form, setForm] = useKept("account", BLANK_ACCOUNT);
  const today = toLocalDateStr();
  const balances = useMemo(() => accountBalances(accounts, transactions), [accounts, transactions]);
  const trend = useMemo(() => netWorthTrend(accounts, transactions, today), [accounts, transactions, today]);
  const opening = Number(form.opening);
  const dueDay = Number(form.dueDay);
  const dueValid = !form.card || (Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31);
  const valid = form.name.trim() !== "" && Number.isFinite(opening) && dueValid;

  const submit = async () => {
    if (!valid) return;
    const ok = await save("accounts", {
      ...(form.id ? { id: form.id } : {}),
      name: form.name.trim(),
      openingBalance: opening,
      dueDay: form.card ? dueDay : null,
    });
    if (ok) setForm(BLANK_ACCOUNT);
  };

  const total = (
    <Figure label="net worth">
      <AnimatedNumber value={netWorth(balances)} format={money} />
    </Figure>
  );

  if (h === 1)
    return (
      <VaultFrame icon={Landmark}>
        <CardSections
          w={w}
          h={h}
          top={total}
          label="Accounts"
          items={accounts}
          row={(a) => (
            <CardLine key={a.id} end={<span data-private>{money(balances.get(a.id) ?? 0)}</span>}>
              {a.name}
            </CardLine>
          )}
        />
      </VaultFrame>
    );

  return (
    <VaultFrame icon={Landmark}>
      <div className="space-y-3">
        {accounts.length > 0 && settings.chart ? <NetWorthChart trend={trend} height={CHART_PX * (h - 1)} heading={total} /> : total}
        <ul className="space-y-1.5">
          {accounts.map((a) => (
            <li key={a.id} className="flex items-center gap-2 text-sm">
              <span data-private className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
              <span data-private className="tabular-nums font-semibold">
                <AnimatedNumber value={balances.get(a.id) ?? 0} format={money} />
              </span>
              <button
                type="button"
                aria-label={`Edit ${a.name}`}
                className={ICON_BUTTON}
                onClick={() => setForm({ id: a.id, name: a.name, opening: String(a.openingBalance), card: !!a.dueDay, dueDay: a.dueDay ? String(a.dueDay) : "" })}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              {!synced(a) && (
                <button type="button" aria-label={`Delete ${a.name}`} className={ICON_BUTTON} onClick={() => void remove("accounts", a.id).then(reloadData)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {(settings.form || form.id) && (
          <>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <input
                aria-label="Account name"
                placeholder="Account name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className={`${FIELD} flex-1 min-w-32`}
              />
              <NumberInput
                unstyled
                step="0.01"
                aria-label="Opening balance"
                placeholder="Opening balance"
                value={form.opening}
                onChange={(e) => setForm((f) => ({ ...f, opening: e.target.value }))}
                className={`${FIELD} w-36 text-right`}
              />
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch aria-label="Credit card" checked={form.card} onCheckedChange={(card) => setForm((f) => ({ ...f, card }))} />
                Credit card
              </label>
              {form.card && (
                <NumberInput
                  unstyled
                  min={1}
                  max={31}
                  step="1"
                  aria-label="Payment due day"
                  placeholder="Payment due day"
                  value={form.dueDay}
                  onChange={(e) => setForm((f) => ({ ...f, dueDay: e.target.value }))}
                  className={`${FIELD} w-36 text-right`}
                />
              )}
              <Button type="submit" size="sm" disabled={!valid}>
                {form.id ? "Save" : "Add"}
              </Button>
            </form>
            <p className="text-[11px] text-muted-foreground">Transactions without an account do not change any balance. Move money between accounts with a Transfer.</p>
          </>
        )}
        {settings.form && <BankLinks />}
      </div>
    </VaultFrame>
  );
}

const BLANK_GOAL = { id: "", name: "", target: "", deadline: "", accountId: "", saved: "" };

export function GoalsCard({ w, h, settings }: CardProps) {
  const { goals, accounts } = useFinance();
  const transactions = useBaseTransactions();
  const { save, remove } = useFinanceActions();
  const accountOptions = useAccountOptions("Track by hand");
  const [form, setForm] = useKept("goal", BLANK_GOAL);
  const today = toLocalDateStr();
  const balances = useMemo(() => accountBalances(accounts, transactions), [accounts, transactions]);
  const target = Number(form.target);
  const valid = form.name.trim() !== "" && target > 0;

  const submit = async () => {
    if (!valid) return;
    const ok = await save("goals", {
      ...(form.id ? { id: form.id } : {}),
      name: form.name.trim(),
      target,
      deadline: form.deadline || null,
      accountId: form.accountId || null,
      saved: form.accountId ? 0 : Number(form.saved) || 0,
    });
    if (ok) setForm(BLANK_GOAL);
  };

  if (h === 1 && goals.length > 0) {
    const rows = goals.map((g) => ({ g, p: goalProgress(g, balances, today) }));
    return (
      <VaultFrame icon={Target}>
        <CardSections
          w={w}
          h={h}
          top={<Figure label="saved">{money(rows.reduce((sum, r) => sum + r.p.saved, 0))}</Figure>}
          label="Savings goals"
          items={rows}
          row={({ g, p }) => (
            <CardLine key={g.id} end={<span data-private>{w > 1 ? `${money(p.saved)} of ${money(g.target)}` : `${Math.round(p.ratio * 100)}%`}</span>}>
              {g.name}
            </CardLine>
          )}
        />
      </VaultFrame>
    );
  }

  return (
    <VaultFrame icon={Target}>
      <div className="space-y-3">
        {goals.length === 0 && <p className={EMPTY}>No goals yet.</p>}
        <div className={cn("grid gap-x-6 gap-y-3", w === 2 && "grid-cols-2", w > 2 && "grid-cols-3")}>
          {goals.map((g) => {
            const p = goalProgress(g, balances, today);
            return (
              <div key={g.id} className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm">
                  <span data-private className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground" data-private>
                    {money(p.saved)} of {money(g.target)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Edit ${g.name}`}
                    className={ICON_BUTTON}
                    onClick={() =>
                      setForm({ id: g.id, name: g.name, target: String(g.target), deadline: g.deadline ?? "", accountId: g.accountId ?? "", saved: String(g.saved) })
                    }
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" aria-label={`Delete ${g.name}`} className={ICON_BUTTON} onClick={() => void remove("goals", g.id)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <Meter label={`${g.name} progress`} value={p.ratio} max={1} color="hsl(160 84% 39%)" />
                {(g.deadline || p.perMonth !== null) && (
                  <p className="text-[11px] text-muted-foreground">
                    {g.deadline && `By ${g.deadline}`}
                    {g.deadline && p.perMonth !== null && " · "}
                    {p.perMonth !== null && (
                      <>
                        <span data-private>{money(p.perMonth)}</span> per month to stay on track
                      </>
                    )}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        {h > 1 && (settings.form || form.id) && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <input
              aria-label="Goal name"
              placeholder="Goal name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className={`${FIELD} flex-1 min-w-32`}
            />
            <NumberInput
              unstyled
              min={0}
              step="0.01"
              aria-label="Target"
              placeholder="Target"
              value={form.target}
              onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))}
              className={`${FIELD} w-28 text-right`}
            />
            <DateField clearable aria-label="Deadline" value={form.deadline} onChange={(v) => setForm((f) => ({ ...f, deadline: v }))} className="w-40" />
            <ThemedSelect
              aria-label="Account"
              value={form.accountId}
              onChange={(v) => setForm((f) => ({ ...f, accountId: v }))}
              options={accountOptions}
              className="w-40"
            />
            {!form.accountId && (
              <NumberInput
                unstyled
                min={0}
                step="0.01"
                aria-label="Saved so far"
                placeholder="Saved so far"
                value={form.saved}
                onChange={(e) => setForm((f) => ({ ...f, saved: e.target.value }))}
                className={`${FIELD} w-32 text-right`}
              />
            )}
            <Button type="submit" size="sm" disabled={!valid}>
              {form.id ? "Save" : "Add"}
            </Button>
          </form>
        )}
      </div>
    </VaultFrame>
  );
}
