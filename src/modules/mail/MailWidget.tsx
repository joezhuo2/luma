import { ChevronRight, Mail } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { CardLink } from "@/components/views/CardLink";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { usesSidecar } from "@/lib/platform";
import { isUnreadMail, useMailReadAt } from "@/lib/mailRead";
import { toLocalDateStr } from "@/lib/utils";
import { JOB_STATUS_LABEL, dueLabel, jobCompany, latestJobs, mailWasConnected, sortBills } from "@/lib/mail";

export function MailWidget({ onClick }: { onClick?: () => void }) {
  const status = useMailStatus(!usesSidecar() || mailWasConnected());
  const accounts = status.data?.accounts ?? [];
  const digest = useMailDigest(accounts);
  const today = toLocalDateStr();
  const bills = digest.data ? sortBills(digest.data.items).filter((b) => b.dueDate && b.dueDate >= today).slice(0, 3) : [];
  const jobs = digest.data ? latestJobs(digest.data.items).slice(0, 2) : [];
  const readAt = useMailReadAt();
  const fresh = digest.data?.items.filter((m) => isUnreadMail(m, readAt)).length ?? 0;

  return (
    <div className="glass-card-hover p-6 group h-full">
      <CardLink label="Open The Courier" onClick={onClick} />
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs uppercase tracking-widest text-primary">The Courier</p>
        <span className="flex items-center gap-2">
          {fresh > 0 && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary tabular-nums"><AnimatedNumber value={fresh} /> new</span>}
          <Mail className="w-4 h-4 text-primary" aria-hidden />
        </span>
      </div>

      {status.isLoading || digest.isLoading ? (
        <SkeletonLines count={4} />
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Connect Gmail or Outlook to see bills and job updates here.</p>
      ) : digest.isError ? (
        <p className="text-sm text-muted-foreground">Could not load your mail: {(digest.error as Error).message}</p>
      ) : bills.length === 0 && jobs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No bills due or job updates.</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {bills.map((b) => (
            <li key={b.id} className="flex items-center gap-3">
              <span data-private className="truncate flex-1 min-w-0">
                {b.from}
              </span>
              {b.amount && (
                <span data-private className="tabular-nums">
                  {b.amount}
                </span>
              )}
              <span className="text-xs shrink-0 text-muted-foreground">{dueLabel(b.dueDate!, today)}</span>
            </li>
          ))}
          {jobs.map((j) => (
            <li key={j.id} className="flex items-center gap-3">
              <span data-private className="truncate flex-1 min-w-0">
                {jobCompany(j)}
              </span>
              <span className="text-xs text-muted-foreground shrink-0">{JOB_STATUS_LABEL[j.jobStatus ?? "update"]}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-primary transition-colors mt-3">
        Open The Courier <ChevronRight className="w-3.5 h-3.5" />
      </p>
    </div>
  );
}
