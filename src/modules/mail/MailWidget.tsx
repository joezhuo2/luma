import { Mail } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { homeSize, type HomeCardProps } from "@/components/views/HomeCard";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { JOB_STATUS_LABEL, dueLabel, jobCompany, latestJobs, mailWasConnected, sortBills } from "@/lib/mail";
import { isUnreadMail, useMailReadAt } from "@/lib/mailRead";
import { usesSidecar } from "@/lib/platform";
import { addDays, toLocalDateStr } from "@/lib/utils";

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
  const rows = [
    ...bills.map((b) => ({ id: b.id, name: b.from, end: <><span data-private>{b.amount}</span> {dueLabel(b.dueDate!, today)}</> })),
    ...latestJobs(items).map((j) => ({ id: j.id, name: jobCompany(j), end: <>{JOB_STATUS_LABEL[j.jobStatus ?? "update"]}</> })),
  ];

  return (
    <CardFrame icon={Mail} onOpen={onClick} loading={status.isLoading || digest.isLoading}>
      {accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Connect Gmail in The Courier to see bills and job updates here.</p>
      ) : digest.isError ? (
        <p className="text-sm text-muted-foreground">Could not load your mail: {(digest.error as Error).message}</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={fresh} />
                <span className="truncate text-sm text-muted-foreground">new mail{fresh !== 1 ? "s" : ""}</span>
              </p>
              {w * h === 1 && rows[0] && (
                <div className="mt-2">
                  <p data-private className="truncate text-sm">
                    {rows[0].name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{rows[0].end}</p>
                </div>
              )}
            </>
          }
          list={(lines) =>
            rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No bills due or job updates.</p>
            ) : (
              <ul>
                {rows.slice(0, lines).map((r) => (
                  <CardLine key={r.id} end={r.end}>
                    {r.name}
                  </CardLine>
                ))}
              </ul>
            )
          }
          extra={
            big && (
              <CardBars
                label="Mail, last 7 days"
                bars={Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({
                  label: new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }),
                  value: items.filter((m) => toLocalDateStr(new Date(m.receivedAt)) === day).length,
                }))}
              />
            )
          }
        />
      )}
    </CardFrame>
  );
}
