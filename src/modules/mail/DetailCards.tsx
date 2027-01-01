import { Package, Receipt, ShieldAlert } from "lucide-react";
import { CardLine } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { ORDER_STATUS_LABEL, dueLabel, formatDay, isOverdue, relativeDate } from "@/lib/mail/mail";
import { MailList, useCourier } from "./courier";
import { ItemRow } from "./mailRows";

const DAY_MS = 86_400_000;

export function BillsCard(card: CardProps) {
  const courier = useCourier();
  const { now, today, showAccount } = courier;
  return (
    <MailList
      {...card}
      icon={Receipt}
      courier={courier}
      items={card.settings.overdue ? courier.bills : courier.bills.filter((b) => !isOverdue(b, today))}
      unit={["bill or payment", "bills and payments"]}
      line={(b) => (
        <CardLine
          key={b.id}
          end={
            <>
              <span data-private>{b.amount}</span> <span className={isOverdue(b, today) ? "text-red-400" : undefined}>{b.dueDate && dueLabel(b.dueDate, today)}</span>
            </>
          }
        >
          {b.from}
        </CardLine>
      )}
      row={(b) => (
        <ItemRow key={b.id} item={b} now={now} showAccount={showAccount} detail={card.w > 1}>
          <div className="shrink-0 text-right">
            {b.amount && (
              <p data-private className="text-sm font-semibold tabular-nums">
                {b.amount}
              </p>
            )}
            {b.dueDate && <p className={`text-xs ${isOverdue(b, today) ? "font-medium text-red-400" : "text-muted-foreground"}`}>{dueLabel(b.dueDate, today)}</p>}
          </div>
        </ItemRow>
      )}
    />
  );
}

export function OrdersCard(card: CardProps) {
  const courier = useCourier();
  const { now, showAccount } = courier;
  return (
    <MailList
      {...card}
      icon={Package}
      courier={courier}
      items={card.settings.delivered ? courier.orders : courier.orders.filter((o) => o.orderStatus !== "delivered")}
      unit={["order", "orders"]}
      line={(o) => (
        <CardLine key={o.id} end={o.deliveryDate ? `Arrives ${formatDay(o.deliveryDate)}` : o.orderStatus && ORDER_STATUS_LABEL[o.orderStatus]}>
          {o.from}
        </CardLine>
      )}
      row={(o) => (
        <ItemRow key={o.id} item={o} now={now} showAccount={showAccount} detail={card.w > 1}>
          {o.orderStatus && (
            <div className="shrink-0 text-right text-xs text-muted-foreground">
              <p>{ORDER_STATUS_LABEL[o.orderStatus]}</p>
              {o.deliveryDate && <p>Arrives {formatDay(o.deliveryDate)}</p>}
            </div>
          )}
        </ItemRow>
      )}
    />
  );
}

export function SecurityCard(card: CardProps) {
  const courier = useCourier();
  const { now, showAccount } = courier;
  const days = Number(card.settings.period);
  return (
    <MailList
      {...card}
      icon={ShieldAlert}
      courier={courier}
      items={days ? courier.security.filter((s) => Date.parse(s.receivedAt) >= now.getTime() - days * DAY_MS) : courier.security}
      unit={["security alert", "security alerts"]}
      empty={days ? `Nothing in the last ${days} days.` : undefined}
      line={(s) => (
        <CardLine key={s.id} end={relativeDate(s.receivedAt, now)}>
          {s.subject || s.from}
        </CardLine>
      )}
      row={(s) => <ItemRow key={s.id} item={s} now={now} showAccount={showAccount} detail={card.w > 1} />}
    />
  );
}
