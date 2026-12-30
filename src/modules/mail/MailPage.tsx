import { useDeferredValue, useEffect, useMemo, useRef, useState, type ElementType, type ReactNode } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { AnimatePresence, m } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SetupKeysButton } from "@/components/SetupKeysButton";
import { ItemNoteLink } from "@/components/ItemNoteLink";
import { appUi, useAppUi } from "@/lib/appUi";
import { isUnreadMail, mailRead, useMailReadAt } from "@/lib/mailRead";
import { useAppActions, useTaskCategories } from "@/contexts/AppContext";
import { AlertTriangle, Briefcase, CheckCheck, ChevronDown, ExternalLink, ListPlus, Mail, Package, RefreshCw, Receipt, Search, ShieldAlert, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { UnreadDot } from "@/components/ui/unread-dot";
import { LazyList } from "@/components/ui/lazy-list";
import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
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
import { useTradesSync } from "@/hooks/useTrades";
import { useDisconnectMail, useMailDigest, useMailMessages, useMailStatus, useRefreshMailDigest } from "@/hooks/useMail";
import { AI_PROVIDER_LABELS } from "@/lib/ai";
import { isDesktop, openExternal } from "@/lib/platform";
import { deliver } from "@/lib/notifications";
import { useNotifySettings } from "@/lib/notifySettings";
import { toLocalDateStr } from "@/lib/utils";
import {
  JOB_STAGES,
  JOB_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  formatDay,
  PROVIDER_LABEL,
  dueLabel,
  isOverdue,
  jobCompany,
  jobFollowUpAlerts,
  jobPipeline,
  needsFollowUp,
  type JobStage,
  mailSummary,
  newestFirst,
  relativeDate,
  sortBills,
  startMailAuth,
  type MailAccount,
  type MailItem,
  type MailListItem,
  type MailProvider,
  type MailStatus,
  mailTask,
} from "@/lib/mail";

const MISSING_ENV: Record<MailProvider, string[]> = {
  google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  microsoft: ["MICROSOFT_CLIENT_ID"],
};

const CONNECTABLE = ["google"] as const;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function openMailLink(e: React.MouseEvent, url: string) {
  if (!isDesktop()) return;
  e.preventDefault();
  openExternal(url).catch((err) => toast.error("Could not open the email", { description: errorText(err) }));
}

async function startConnect(provider: MailProvider) {
  const { url } = await startMailAuth(provider);
  await openExternal(url);
}

function reconnect(account: MailAccount) {
  startConnect(account.provider)
    .then(() => toast("Finish signing in in your browser", { description: `Sign in as ${account.email}.` }))
    .catch((err) => toast.error("Could not start sign-in", { description: errorText(err) }));
}

function ConnectButtons({ status }: { status: MailStatus }) {
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const missing = CONNECTABLE.filter((p) => !status.providers[p]?.configured);

  async function connect(provider: MailProvider) {
    setError(null);
    try {
      await startConnect(provider);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {CONNECTABLE.map((p) => (
          <Button key={p} size="sm" onClick={() => connect(p)} disabled={!status.providers[p]?.configured}>
            <Mail /> Connect {PROVIDER_LABEL[p]}
          </Button>
        ))}
      </div>
      {missing.length > 0 && isDesktop() && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Add your Google client ID and secret to connect Gmail.</p>
          <SetupKeysButton onSaved={() => void queryClient.invalidateQueries({ queryKey: ["mail"] })} />
        </div>
      )}
      {!isDesktop() &&
        missing.map((p) => (
          <p key={p} className="text-xs text-muted-foreground">
            {PROVIDER_LABEL[p]} needs {MISSING_ENV[p].map((v, i) => <span key={v}>{i > 0 && " and "}<code>{v}</code></span>)} in <code>.env.local</code>.
          </p>
        ))}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function Accounts({ status }: { status: MailStatus }) {
  const disconnect = useDisconnectMail();
  const [pending, setPending] = useState<MailAccount | null>(null);

  const confirm = () => {
    if (!pending) return;
    const account = pending;
    setPending(null);
    disconnect.mutate(account.id, {
      onSuccess: () => toast.success(`Disconnected ${account.email}`),
      onError: (err) => toast.error("Could not disconnect the account", { description: err.message }),
    });
  };

  return (
    <div className="glass-card p-5 space-y-4">
      <p className="text-xs text-muted-foreground uppercase tracking-widest">Accounts</p>
      <ul className="space-y-2">
        {status.accounts.map((a) => (
          <li key={a.id} className="flex items-center gap-3 text-sm">
            <span className="text-xs text-muted-foreground w-14 shrink-0">{PROVIDER_LABEL[a.provider]}</span>
            <span className="truncate flex-1 min-w-0">{a.email}</span>
            <Button size="sm" variant="ghost" onClick={() => reconnect(a)}>
              <RefreshCw /> Reconnect
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPending(a)} disabled={disconnect.isPending}>
              Disconnect
            </Button>
          </li>
        ))}
      </ul>
      <ConnectButtons status={status} />
      <AlertDialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {pending?.email}?</AlertDialogTitle>
            <AlertDialogDescription>The Courier stops reading this mailbox. Your email itself is not touched.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirm} className={buttonVariants({ variant: "destructive" })}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ItemRow({ item, now, showAccount, children }: { item: MailItem; now: Date; showAccount: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const readAt = useMailReadAt();
  const panelId = `mail-details-${item.id}`;
  const { addTask } = useAppActions();
  const categories = useTaskCategories();
  const makeTask = async () => {
    const task = mailTask(item, categories[0]?.id ?? "", toLocalDateStr());
    if (await addTask(task)) toast.success("Task added to The Engine", { description: `${task.name} · due ${task.endDate}` });
  };
  const details = [
    ...(item.details ?? []),
    { label: "From", value: item.fromAddress },
    { label: "Received", value: new Date(item.receivedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) },
  ];
  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_3.25rem]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 transition-colors ${item.confident ? "" : "opacity-60"}`}
      >
        <div className="flex-1 min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium">
            <span data-private className="truncate">
              {item.subject || "(no subject)"}
            </span>
            <UnreadDot label="New mail" unread={isUnreadMail(item, readAt)} />
          </p>
          <p className="text-xs text-muted-foreground truncate">
            <span data-private>{item.from}</span> · {relativeDate(item.receivedAt, now)}
            {showAccount && ` · ${item.account}`}
            {!item.confident && <span className="ml-1.5 rounded border border-border px-1 text-[11px] uppercase tracking-wide">unsure</span>}
          </p>
        </div>
        {children}
        <ChevronDown className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            id={panelId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="mx-2 mb-2 rounded-lg border border-border/60 bg-background/30 p-3 space-y-2 text-xs">
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                {details.map((d) => (
                  <div key={d.label} className="contents">
                    <dt className="text-muted-foreground">{d.label}</dt>
                    <dd data-private className="min-w-0 break-words">
                      {d.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {item.snippet && (
                <p data-private className="text-muted-foreground">
                  {item.snippet}
                </p>
              )}
              <a href={item.url} target="_blank" rel="noreferrer" onClick={(e) => openMailLink(e, item.url)} className="inline-flex items-center gap-1 text-primary hover:underline">
                Open email <ExternalLink className="w-3 h-3" aria-hidden />
              </a>
              <button type="button" onClick={() => void makeTask()} className="ml-3 inline-flex items-center gap-1 text-primary hover:underline">
                Make task <ListPlus className="w-3 h-3" aria-hidden />
              </button>
              <ItemNoteLink kind="mail" itemId={item.id} title={item.subject} meta={{ url: item.url }} className="ml-2 align-middle" />
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </li>
  );
}

function MailRow({ item, now, showAccount }: { item: MailListItem; now: Date; showAccount: boolean }) {
  const readAt = useMailReadAt();
  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_3.25rem]">
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => openMailLink(e, item.url)}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 transition-colors"
      >
        <div className="flex-1 min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium">
            <span data-private className="truncate">
              {item.subject || "(no subject)"}
            </span>
            <UnreadDot label="New mail" unread={isUnreadMail(item, readAt)} />
          </p>
          <p className="text-xs text-muted-foreground truncate">
            <span data-private>{item.from}</span> · {relativeDate(item.receivedAt, now)}
            {showAccount && ` · ${item.account}`}
          </p>
          {item.snippet && (
            <p data-private className="text-xs text-muted-foreground/70 truncate">
              {item.snippet}
            </p>
          )}
        </div>
        <ExternalLink className="w-3.5 h-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </a>
    </li>
  );
}

function Card({
  title,
  icon: Icon,
  rows,
  days,
  tabs,
  emptyText,
  resetKey,
}: {
  title: string;
  icon: ElementType;
  rows: ReactNode[];
  days: number;
  tabs?: ReactNode;
  emptyText?: string;
  resetKey?: string;
}) {
  return (
    <section className="glass-card-hover p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs text-muted-foreground uppercase tracking-widest">{title}</h2>
        <Icon className="w-4 h-4 text-primary" aria-hidden />
      </div>
      {tabs}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{emptyText ?? `Nothing in the last ${days} days.`}</p> : <LazyList key={resetKey} rows={rows} className="max-h-96" />}
    </section>
  );
}

function Dashboard({ status }: { status: MailStatus }) {
  const digest = useMailDigest(status.accounts);
  const [stage, setStage] = useState<JobStage>("applied");
  const items = digest.data?.items;
  const { jobFollowUps } = useNotifySettings();
  useEffect(() => {
    if (items && jobFollowUps) deliver(jobFollowUpAlerts(items, new Date()));
  }, [items, jobFollowUps]);
  const refresh = useRefreshMailDigest(status.accounts);
  const messages = useMailMessages(status.accounts);
  const wanted = useAppUi((s) => s.mailSearch);
  const [query, setQuery] = useState(wanted ?? "");
  const searchBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (wanted === null) return;
    setQuery(wanted);
    appUi.setMailSearch(null);
    searchBox.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [wanted]);
  const deferredQuery = useDeferredValue(query).trim().toLowerCase();
  const readAt = useMailReadAt();
  const hasUnread = useMemo(() => [...(items ?? []), ...(messages.data?.items ?? [])].some((m) => isUnreadMail(m, readAt)), [items, messages.data, readAt]);
  const now = new Date();
  const today = toLocalDateStr(now);
  const showAccount = status.accounts.length > 1;
  const days = status.cache.retainDays;
  const data = digest.data;
  const lists = useMemo(
    () =>
      data && {
        bills: sortBills(data.items),
        board: jobPipeline(data.items),
        orders: newestFirst(data.items, "order"),
        security: newestFirst(data.items, "security"),
      },
    [data],
  );

  const header = (
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div>
        <h1 className="text-lg font-semibold">The Courier</h1>
        <p className="text-xs text-muted-foreground">
          {status.ai.configured ? `Unsure emails are checked by ${AI_PROVIDER_LABELS[status.ai.provider]}${status.ai.model ? ` (${status.ai.model})` : ""}` : "Keyword sorting only"}
          {data && ` · Updated ${relativeDate(data.generatedAt, now)}`}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <IconButton icon={CheckCheck} label="Mark all as read" onClick={() => mailRead.markAll()} disabled={!hasUnread} />
        <IconButton
          icon={RefreshCw}
          label="Refresh"
          spinning={refresh.isPending}
          onClick={() => refresh.mutate(undefined, { onError: (err) => toast.error("Could not refresh mail", { description: err.message }) })}
          disabled={refresh.isPending || digest.isLoading}
        />
      </div>
    </div>
  );

  if (digest.isLoading) {
    return (
      <>
        {header}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="glass-card p-5">
              <SkeletonLines count={4} />
            </div>
          ))}
        </div>
      </>
    );
  }

  if (digest.isError || !data || !lists) {
    return (
      <>
        {header}
        <div role="alert" className="glass-card p-6 flex items-center gap-3 text-sm">
          <AlertTriangle className="w-5 h-5 text-destructive shrink-0" />
          Could not load your mail: {errorText(digest.error)}
        </div>
      </>
    );
  }

  const summary = mailSummary(data.items, now);
  const { bills, board, orders, security } = lists;
  const jobs = board[stage];
  const allMail = (messages.data?.items ?? []).filter(
    (m) => !deferredQuery || [m.from, m.fromAddress, m.subject, m.snippet].some((v) => v?.toLowerCase().includes(deferredQuery)),
  );
  const row = (item: MailItem, extra?: ReactNode) => (
    <ItemRow key={item.id} item={item} now={now} showAccount={showAccount}>
      {extra}
    </ItemRow>
  );

  return (
    <>
      {header}
      {data.errors.length > 0 && (
        <ul role="alert" className="glass-card p-4 space-y-1 text-xs text-amber-400">
          {data.errors.map((e) => (
            <li key={e.accountId} className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 min-w-0">Could not read {e.account}: {e.message}</span>
              {status.accounts.some((a) => a.id === e.accountId) && (
                <Button size="sm" variant="ghost" className="h-6" onClick={() => reconnect(status.accounts.find((a) => a.id === e.accountId) as MailAccount)}>
                  <RefreshCw /> Reconnect
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ["Bills due in 7 days", summary.billsDue],
          ["Active applications", summary.activeJobs],
          ["Orders this week", summary.orders],
          ["Security alerts this week", summary.security],
        ].map(([label, count]) => (
          <div key={label} className="glass-card p-4">
            <p className="text-2xl font-bold"><AnimatedNumber value={Number(count)} /></p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      {data.items.length === 0 ? (
        <div className="glass-card p-8 text-center text-sm text-muted-foreground">No bills, job applications, orders or security alerts in the last {days} days.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card
            title="Bills & payments"
            icon={Receipt}
            days={days}
            rows={bills.map((b) =>
              row(
                b,
                <div className="text-right shrink-0">
                  {b.amount && (
                    <p data-private className="text-sm font-semibold tabular-nums">
                      {b.amount}
                    </p>
                  )}
                  {b.dueDate && <p className={`text-xs ${isOverdue(b, today) ? "text-red-400 font-medium" : "text-muted-foreground"}`}>{dueLabel(b.dueDate, today)}</p>}
                </div>,
              ),
            )}
          />
          <Card
            title="Job applications"
            icon={Briefcase}
            resetKey={stage}
            days={days}
            rows={jobs.map((j) =>
              row(
                { ...j, from: jobCompany(j) },
                needsFollowUp(j, stage, now) ? <span className="shrink-0 rounded-full bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">Follow up</span> : undefined,
              ),
            )}
            tabs={
              <div role="tablist" aria-label="Application stage" className="mb-2 flex gap-1">
                {JOB_STAGES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="tab"
                    aria-selected={stage === s}
                    onClick={() => setStage(s)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${stage === s ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-primary/5"}`}
                  >
                    {JOB_STATUS_LABEL[s]} <AnimatedNumber className="opacity-70" value={board[s].length} />
                  </button>
                ))}
              </div>
            }
          />
          <Card
            title="Orders & deliveries"
            icon={Package}
            days={days}
            rows={orders.map((o) =>
              row(
                o,
                o.orderStatus && (
                  <div className="shrink-0 text-right text-xs text-muted-foreground">
                    <p>{ORDER_STATUS_LABEL[o.orderStatus]}</p>
                    {o.deliveryDate && <p>Arrives {formatDay(o.deliveryDate)}</p>}
                  </div>
                ),
              ),
            )}
          />
          <Card title="Security alerts" icon={ShieldAlert} days={days} rows={security.map((s) => row(s))} />
        </div>
      )}
      <div ref={searchBox} className="relative scroll-mt-4">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search mail"
          placeholder="Search all mail by sender, subject or text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-8 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      <Card
        resetKey={deferredQuery}
        title="All mail"
        icon={Mail}
        days={days}
        emptyText={messages.isLoading ? "Loading mail..." : deferredQuery ? "No emails match your search." : "No emails cached yet."}
        rows={allMail.map((m) => <MailRow key={m.id} item={m} now={now} showAccount={showAccount} />)}
      />
    </>
  );
}

export default function MailPage() {
  const status = useMailStatus();
  const { refetch } = status;
  useTradesSync();

  useEffect(() => {
    const onFocus = () => void refetch();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refetch]);

  return (
    <div className="space-y-4">
      {status.isLoading ? (
        <div className="glass-card p-6">
          <SkeletonLines count={3} />
        </div>
      ) : status.isError || !status.data ? (
        <div role="alert" className="glass-card p-6 flex items-center gap-3 text-sm">
          <AlertTriangle className="w-5 h-5 text-destructive shrink-0" />
          Could not reach The Courier: {errorText(status.error)}
        </div>
      ) : status.data.accounts.length === 0 ? (
        <div className="glass-card p-8 text-center space-y-4">
          <Mail className="w-8 h-8 text-primary mx-auto" aria-hidden />
          <div className="space-y-1">
            <p className="text-sm font-semibold">Connect an email account</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              The Courier reads Gmail to pick out bills, job applications, orders and security alerts. It only reads mail.
            </p>
          </div>
          <div className="flex justify-center text-left">
            <ConnectButtons status={status.data} />
          </div>
        </div>
      ) : (
        <>
          <Dashboard status={status.data} />
          <Accounts status={status.data} />
        </>
      )}
    </div>
  );
}
