import type { ReactNode } from "react";
import { Inbox } from "lucide-react";
import { CardLine } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { bodyPx, fitRows } from "@/components/cards/cardRows";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { dueLabel, formatDay, mailSummary, relativeDate } from "@/lib/mail/mail";
import { addDays, cn } from "@/lib/utils";
import { CourierFrame, useCourier } from "./courier";

const NUMBER_PX = 60;
const GAP_PX = 16;
const COLUMNS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3", "grid-cols-4"];

interface Headline {
  key: string;
  label: string;
  value: number;
  next: { id: string; name: string; end?: ReactNode }[];
}

export default function HeadlinesCard({ w, h, settings }: CardProps) {
  const courier = useCourier();
  const { rest, subs, bills, orders, security, now, today } = courier;
  const summary = mailSummary(rest, now);
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const recent = (item: { receivedAt: string }) => Date.parse(item.receivedAt) >= weekAgo;
  const headlines: Headline[] = [
    {
      key: "bills",
      label: "Bills due in 7 days",
      value: summary.billsDue,
      next: bills.filter((b) => b.dueDate && b.dueDate >= today && b.dueDate <= addDays(today, 7)).map((b) => ({ id: b.id, name: b.from, end: dueLabel(b.dueDate!, today) })),
    },
    {
      key: "subscriptions",
      label: "Subscriptions",
      value: subs.length,
      next: subs
        .filter(({ s }) => s.next && s.next >= today)
        .sort((a, b) => a.s.next!.localeCompare(b.s.next!))
        .map(({ s }) => ({ id: s.key, name: s.service, end: formatDay(s.next!) })),
    },
    { key: "orders", label: "Orders this week", value: summary.orders, next: orders.filter(recent).map((o) => ({ id: o.id, name: o.from, end: o.deliveryDate ? formatDay(o.deliveryDate) : relativeDate(o.receivedAt, now) })) },
    { key: "security", label: "Security alerts this week", value: summary.security, next: security.filter(recent).map((s) => ({ id: s.id, name: s.subject || s.from, end: relativeDate(s.receivedAt, now) })) },
  ];
  const shown = headlines.filter((t) => settings[t.key]);
  const columns = Math.min(shown.length, w === 3 ? 4 : 2);
  const lines = Math.ceil(shown.length / Math.max(1, columns));
  const room = (bodyPx(h) - GAP_PX * (lines - 1)) / Math.max(1, lines) - NUMBER_PX;

  return (
    <CourierFrame icon={Inbox} courier={courier}>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">Every number is off. Turn one on in the card settings.</p>
      ) : (
        <div className={cn("grid gap-x-6 gap-y-4", COLUMNS[columns])}>
          {shown.map((t) => (
            <div key={t.key} className="min-w-0">
              <p className="text-3xl font-bold leading-9">
                <AnimatedNumber value={t.value} />
              </p>
              <p className="truncate text-xs text-muted-foreground" title={t.label}>
                {t.label}
              </p>
              {settings.next && (
                <ul aria-label={`Next: ${t.label}`} className="mt-2">
                  {t.next.slice(0, fitRows(t.next.length, room, { more: false }).shown).map((n) => (
                    <CardLine key={n.id} end={n.end}>
                      {n.name}
                    </CardLine>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </CourierFrame>
  );
}
