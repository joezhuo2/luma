import { Mail } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { homeSize, type HomeCardProps } from "@/components/views/HomeCard";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { dueLabel, formatDay, mailWasConnected, sortBills, type MailItem } from "@/lib/mail/mail";
import { isUnreadMail, useMailReadAt } from "@/lib/mail/mailRead";
import { subscriptions } from "@/lib/mail/subscriptions";
import { usesSidecar } from "@/lib/native/platform";
import { addDays, toLocalDateStr } from "@/lib/utils";

const RENEWS_SOON_DAYS = 30;

function NewMail({ count }: { count: number }) {
  return (
    <p className="flex items-baseline gap-2">
      <AnimatedNumber className="text-3xl font-bold" value={count} />
      <span className="truncate text-sm text-muted-foreground">new mail{count !== 1 ? "s" : ""}</span>
    </p>
  );
}

interface Due {
  id: string;
  date: string;
  name: string;
  amount?: string;
  note: string;
}

function DueLine({ due }: { due: Due }) {
  return (
    <CardLine
      end={
        <>
          <span data-private>{due.amount}</span> {due.note}
        </>
      }
    >
      {due.name}
    </CardLine>
  );
}

function MailWeek({ items, today }: { items: MailItem[]; today: string }) {
  return (
    <CardBars
      label="Mail, last 7 days"
      bars={Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({
        label: new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }),
        value: items.filter((m) => toLocalDateStr(new Date(m.receivedAt)) === day).length,
      }))}
    />
  );
}

export function MailWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const status = useMailStatus(!usesSidecar() || mailWasConnected());
  const accounts = status.data?.accounts ?? [];
  const digest = useMailDigest(accounts);
  const today = toLocalDateStr();
  const items = digest.data?.items ?? [];
  const readAt = useMailReadAt();
  const fresh = items.filter((m) => isUnreadMail(m, readAt)).length;
  const bills = sortBills(items)
    .filter((b) => b.dueDate && b.dueDate >= today)
    .map((b): Due => ({ id: b.id, date: b.dueDate!, name: b.from, amount: b.amount, note: dueLabel(b.dueDate!, today) }));
  const renewals = subscriptions(digest.data?.subscriptions ?? [], items, today)
    .filter((s) => s.next && s.next >= today && s.next <= addDays(today, RENEWS_SOON_DAYS) && !bills.some((b) => b.id === s.item.id))
    .map((s): Due => ({ id: s.key, date: s.next!, name: s.service, amount: s.price, note: `${s.trial ? "trial ends" : s.estimated ? "renews about" : "renews"} ${formatDay(s.next!)}` }));
  const due = [...bills, ...renewals].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <CardFrame icon={Mail} onOpen={onClick} loading={status.isLoading || digest.isLoading}>
      {accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Connect Gmail or Outlook in The Courier to see your bills and subscriptions here.</p>
      ) : digest.isError ? (
        <p className="text-sm text-muted-foreground">Could not load your mail: {(digest.error as Error).message}</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={<NewMail count={fresh} />}
          items={due}
          empty="No bills or renewals coming up."
          row={(d) => <DueLine key={d.id} due={d} />}
          extra={big && <MailWeek items={items} today={today} />}
        />
      )}
    </CardFrame>
  );
}
