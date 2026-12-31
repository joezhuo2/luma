import { useState } from "react";
import { m } from "framer-motion";
import { Check, EyeOff, Repeat, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { CardLine } from "@/components/cards/CardFrame";
import { ItemActions } from "@/components/links/Related";
import type { CardProps } from "@/components/cards/card";
import { useAppActions, useTransactions } from "@/contexts/AppContext";
import { useFinance } from "@/hooks/useFinance";
import { useChangeSubscription } from "@/hooks/useMail";
import { categorise } from "@/lib/finance";
import { useIsInstalled } from "@/lib/installedModules";
import { itemKey } from "@/lib/items";
import { formatDay, relativeDate, type MailAccount, type SubscriptionAction } from "@/lib/mail";
import { parseAmount, type subscriptionCharge } from "@/lib/mailPurchases";
import type { Subscription } from "@/lib/subscriptions";
import { undoToast } from "@/lib/undo";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { MailList, PANEL_ACTION, useCourier } from "./courier";
import { ItemRow } from "./mailRows";

const PERIOD_LABEL = { week: "week", month: "month", quarter: "3 months", year: "year" };

type Charge = ReturnType<typeof subscriptionCharge>;
interface SubscriptionActions {
  log: ((s: Subscription, charge: NonNullable<Charge>) => Promise<void>) | null;
  drop: (s: Subscription, action: Exclude<SubscriptionAction, "restore">) => void;
}

function useSubscriptionActions(accounts: MailAccount[]): SubscriptionActions {
  const installed = useIsInstalled("financials");
  const { rules } = useFinance();
  const transactions = useTransactions();
  const { addTransaction } = useAppActions();
  const change = useChangeSubscription(accounts);
  const log = async (s: Subscription, { logged: _logged, ...entry }: NonNullable<Charge>) => {
    if (await addTransaction({ ...entry, type: "expense", categoryId: categorise(entry.name, rules, transactions) })) {
      toast.success(`${s.service} logged in The Vault`);
    }
  };
  const send = (key: string, action: SubscriptionAction, onSuccess?: () => void) =>
    change.mutate({ key, action }, { onSuccess, onError: (err) => toast.error("Could not change your subscriptions", { description: `${err.message}. Try again.` }) });
  const drop: SubscriptionActions["drop"] = (s, action) =>
    send(s.key, action, () =>
      undoToast(action === "hide" ? `${s.service} is hidden from your subscriptions` : `${s.service} removed until a new email arrives`, () => send(s.key, "restore")),
    );
  return { log: installed ? log : null, drop };
}

function priceNews({ priceChange }: Subscription): string | null {
  if (!priceChange) return null;
  const { from, to, date } = priceChange;
  const drops = (parseAmount(from) ?? 0) > (parseAmount(to) ?? Infinity);
  return `Price goes ${drops ? "down" : "up"}${to ? ` to ${to}` : ""}${date ? ` on ${formatDay(date)}` : ""}`;
}

function SubscriptionRow({ subscription: s, charge, now, showAccount, detail, actions }: { subscription: Subscription; charge: Charge; now: Date; showAccount: boolean; detail: boolean; actions: SubscriptionActions }) {
  const [saving, setSaving] = useState(false);
  const today = toLocalDateStr(now);
  const news = priceNews(s);
  const log = async () => {
    if (!charge) return;
    setSaving(true);
    await actions.log?.(s, charge).finally(() => setSaving(false));
  };
  const Icon = charge?.logged ? Check : Wallet;
  return (
    <ItemRow
      item={s.item}
      itemKey={itemKey({ kind: "subscription", id: `mail:${s.key}` })}
      now={now}
      showAccount={showAccount}
      detail={detail}
      title={s.service}
      note={news ? <span className="text-amber-400">{news}</span> : s.item.kept ? `Last email ${relativeDate(s.item.receivedAt, now)}` : <span data-private>{s.item.subject || "(no subject)"}</span>}
      actions={
        <>
          {actions.log && charge && (
            <button type="button" onClick={() => void log()} disabled={charge.logged || saving} className={PANEL_ACTION}>
              {charge.logged ? "Logged in The Vault" : "Log in The Vault"}
              <m.span key={String(charge.logged)} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.2 }} className="inline-flex">
                <Icon className="w-3 h-3" aria-hidden />
              </m.span>
            </button>
          )}
          <button type="button" onClick={() => actions.drop(s, "remove")} className={PANEL_ACTION}>
            Remove <Trash2 className="w-3 h-3" aria-hidden />
          </button>
          <button type="button" onClick={() => actions.drop(s, "hide")} className={PANEL_ACTION}>
            Not a subscription <EyeOff className="w-3 h-3" aria-hidden />
          </button>
          <ItemActions item={{ kind: "subscription", id: `mail:${s.key}`, title: s.service }} />
        </>
      }
    >
      <div className="shrink-0 text-right">
        {s.price && (
          <p data-private className="text-sm font-semibold tabular-nums">
            {s.price}
            {s.period && <span className="text-xs font-normal text-muted-foreground"> / {PERIOD_LABEL[s.period]}</span>}
          </p>
        )}
        {s.next && (
          <p className={`text-xs ${s.trial ? "font-medium text-amber-400" : "text-muted-foreground"}`}>
            {s.trial ? "Trial ends" : s.estimated ? "Renews about" : "Renews"} {s.next === today ? "today" : `${formatDay(s.next)}${s.next > addDays(today, 180) ? `, ${s.next.slice(0, 4)}` : ""}`}
          </p>
        )}
      </div>
    </ItemRow>
  );
}

export default function SubscriptionsCard(card: CardProps) {
  const courier = useCourier();
  const actions = useSubscriptionActions(courier.accounts);
  const { now, today, showAccount } = courier;
  const within = Number(card.settings.within);
  const items = within ? courier.subs.filter(({ s }) => s.next && s.next >= today && s.next <= addDays(today, within)) : courier.subs;
  return (
    <MailList
      {...card}
      icon={Repeat}
      courier={courier}
      items={items}
      unit={["subscription", "subscriptions"]}
      empty={within ? `Nothing renews in the next ${within} days.` : "No subscriptions found in your mail."}
      line={({ s }) => (
        <CardLine
          key={s.key}
          end={
            <>
              <span data-private>{s.price}</span> {s.next && formatDay(s.next)}
            </>
          }
        >
          {s.service}
        </CardLine>
      )}
      row={({ s, charge }) => <SubscriptionRow key={s.key} subscription={s} charge={charge} now={now} showAccount={showAccount} detail={card.w > 1} actions={actions} />}
    />
  );
}
