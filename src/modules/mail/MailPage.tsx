import { useContext, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCheck, Mail, RefreshCw } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { IconButton } from "@/components/ui/icon-button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { useMailDigest, useMailMessages, useMailStatus, useRefreshMailDigest } from "@/hooks/useMail";
import { useTradesSync } from "@/hooks/useTrades";
import { AI_PROVIDER_LABELS } from "@/lib/ai/ai";
import { announce } from "@/lib/app/announce";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { PageHints } from "@/components/links/Hints";
import { useOpenRequest } from "@/lib/items/openItem";
import { spotItem } from "@/lib/items/spotItem";
import { reveal } from "@/modules/jobs/pageCards";
import { arrange, cardLayouts, isHidden } from "@/lib/cards/cardLayout";
import { useIsInstalled } from "@/lib/settings/installedModules";
import { jobFollowUpAlerts, relativeDate, type MailAccount, type MailStatus } from "@/lib/mail/mail";
import { isUnreadMail, mailRead, useMailReadAt } from "@/lib/mail/mailRead";
import { useNotifySettings } from "@/lib/settings/notifySettings";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import AccountsCard from "./AccountsCard";
import AllMailCard from "./AllMailCard";
import { ConnectButtons, reconnect } from "./connect";
import { BillsCard, OrdersCard, SecurityCard } from "./DetailCards";
import HeadlinesCard from "./HeadlinesCard";
import { mailCards } from "./specs";
import SubscriptionsCard from "./SubscriptionsCard";
import { errorText } from "@/lib/values";

const CARDS = mailCards({ headlines: HeadlinesCard, "all-mail": AllMailCard, bills: BillsCard, subscriptions: SubscriptionsCard, orders: OrdersCard, security: SecurityCard, accounts: AccountsCard });
const ALL_MAIL = CARDS.find((c) => c.id === "all-mail")!;

function Dashboard({ status }: { status: MailStatus }) {
  const digest = useMailDigest(status.accounts);
  const queryClient = useQueryClient();
  const navigate = useContext(NoteNavigateContext);
  const hasJobs = useIsInstalled("jobs");
  const items = digest.data?.items;
  const { jobFollowUps } = useNotifySettings();
  useEffect(() => {
    if (items && jobFollowUps) announce("job-follow-up", jobFollowUpAlerts(items, new Date()), hasJobs && navigate ? () => navigate("jobs") : undefined);
  }, [items, jobFollowUps, hasJobs, navigate]);
  const refresh = useRefreshMailDigest(status.accounts);
  const messages = useMailMessages(status.accounts);
  const wanted = useAppUi((s) => s.mailSearch);
  useEffect(() => {
    const layout = cardLayouts.get("mail");
    if (wanted === null || !isHidden(layout, ALL_MAIL)) return;
    cardLayouts.show("mail", ALL_MAIL.id, arrange(layout, CARDS), ALL_MAIL.defaultSize);
    toast("All mail is back on the page to show your search");
  }, [wanted]);
  useOpenRequest(
    "subscription",
    (item) => {
      reveal("mail", CARDS, "subscriptions");
      return spotItem(item, () => appUi.setMailSearch(item.title));
    },
    !digest.isLoading,
    "mail:",
  );
  const readAt = useMailReadAt();
  const hasUnread = useMemo(() => [...(items ?? []), ...(messages.data?.items ?? [])].some((m) => isUnreadMail(m, readAt)), [items, messages.data, readAt]);
  const now = new Date();
  const data = digest.data;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
      <div>
        <h1 className="text-lg font-semibold">The Courier</h1>
        <p className="text-xs text-muted-foreground">
          {status.ai.configured ? `Unsure emails are checked by ${AI_PROVIDER_LABELS[status.ai.provider]}${status.ai.model ? ` (${status.ai.model})` : ""}` : "Keyword sorting only"}
          {data && ` · Updated ${relativeDate(data.generatedAt, now)}`}
        </p>
      </div>
        <HeaderActions
          section="courier"
          primaryFirst
          actions={[
            { id: "mark-read", icon: CheckCheck, label: "Mark all as read", onSelect: () => mailRead.markAll(), disabled: !hasUnread },
            {
              id: "refresh",
              icon: RefreshCw,
              label: "Refresh",
              onSelect: () => refresh.mutate(undefined, { onError: (err) => toast.error("Could not refresh mail", { description: err.message }) }),
              busy: refresh.isPending,
              disabled: digest.isLoading,
            },
          ]}
        />
        <CardControls page="mail" cards={CARDS} />
      </div>
      {digest.isError && (
        <div role="alert" className="glass-card flex items-center gap-3 p-6 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          Could not load your mail: {errorText(digest.error)}
        </div>
      )}
      {!!data?.errors.length && (
        <ul role="alert" className="glass-card p-4 space-y-1 text-xs text-amber-400">
          {data.errors.map((e) => (
            <li key={e.accountId} className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 min-w-0">Could not read {e.account}: {e.message}</span>
              {status.accounts.some((a) => a.id === e.accountId) && (
                <IconButton icon={RefreshCw} label="Reconnect" variant="ghost" small onClick={() => reconnect(status.accounts.find((a) => a.id === e.accountId) as MailAccount, queryClient)} />
              )}
            </li>
          ))}
        </ul>
      )}
      <PageHints page="mail" />
      <CardGrid page="mail" cards={CARDS} />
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
              The Courier reads Gmail and Outlook to pick out bills, subscriptions, orders and security alerts. It only reads mail.
            </p>
          </div>
          <div className="flex justify-center text-left">
            <ConnectButtons status={status.data} />
          </div>
        </div>
      ) : (
        <Dashboard status={status.data} />
      )}
    </div>
  );
}
