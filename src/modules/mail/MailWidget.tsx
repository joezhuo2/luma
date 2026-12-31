import { Mail } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { homeSize, type HomeCardProps } from "@/components/views/HomeCard";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { dueLabel, mailWasConnected, sortBills, type MailItem } from "@/lib/mail";
import { isUnreadMail, useMailReadAt } from "@/lib/mailRead";
import { usesSidecar } from "@/lib/platform";
import { addDays, toLocalDateStr } from "@/lib/utils";

function NewMail({ count }: { count: number }) {
  return (
    <p className="flex items-baseline gap-2">
      <AnimatedNumber className="text-3xl font-bold" value={count} />
      <span className="truncate text-sm text-muted-foreground">new mail{count !== 1 ? "s" : ""}</span>
    </p>
  );
}

function BillLine({ bill, today }: { bill: MailItem; today: string }) {
  return (
    <CardLine
      end={
        <>
          <span data-private>{bill.amount}</span> {dueLabel(bill.dueDate!, today)}
        </>
      }
    >
      {bill.from}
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
  const bills = sortBills(items).filter((b) => b.dueDate && b.dueDate >= today);
  return (
    <CardFrame icon={Mail} onOpen={onClick} loading={status.isLoading || digest.isLoading}>
      {accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Connect Gmail in The Courier to see your bills here.</p>
      ) : digest.isError ? (
        <p className="text-sm text-muted-foreground">Could not load your mail: {(digest.error as Error).message}</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={<NewMail count={fresh} />}
          items={bills}
          empty="No bills due."
          row={(bill) => <BillLine key={bill.id} bill={bill} today={today} />}
          extra={big && <MailWeek items={items} today={today} />}
        />
      )}
    </CardFrame>
  );
}
