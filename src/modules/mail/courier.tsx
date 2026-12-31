import { useMemo, type MouseEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { CardFrame, CardSections } from "@/components/cards/CardFrame";
import type { CardProps } from "@/components/cards/card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { LazyList } from "@/components/ui/lazy-list";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { mailWasConnected, newestFirst, sortBills } from "@/lib/mail";
import { subscriptionCharge } from "@/lib/mailPurchases";
import { isDesktop, openExternal, usesSidecar } from "@/lib/platform";
import { subscriptionKey, subscriptions } from "@/lib/subscriptions";
import { toLocalDateStr } from "@/lib/utils";
import { useKnownSources } from "@/modules/financials/shared";

export const PANEL_ACTION = "inline-flex items-center gap-1 rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:text-muted-foreground disabled:no-underline";

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function openMailLink(e: MouseEvent, url: string) {
  if (!isDesktop()) return;
  e.preventDefault();
  openExternal(url).catch((err) => toast.error("Could not open the email", { description: errorText(err) }));
}

export function useCourier() {
  const status = useMailStatus(!usesSidecar() || mailWasConnected());
  const accounts = status.data?.accounts ?? [];
  const digest = useMailDigest(accounts);
  const known = useKnownSources();
  const data = digest.data;
  const now = new Date();
  const today = toLocalDateStr(now);
  const lists = useMemo(() => {
    const items = data?.items ?? [];
    const subs = subscriptions(data?.subscriptions ?? [], items, today).map((s) => ({ s, charge: subscriptionCharge(s, items, known, today) }));
    const keys = new Set(subs.map(({ s }) => s.key));
    const rest = items.filter((i) => i.category !== "order" || !i.subscription || !keys.has(subscriptionKey(i.subscription.service)));
    return { rest, subs, bills: sortBills(rest), orders: newestFirst(rest, "order"), security: newestFirst(rest, "security") };
  }, [data, known, today]);
  return {
    status: status.data,
    accounts,
    showAccount: accounts.length > 1,
    days: status.data?.cache?.retainDays ?? 0,
    now,
    today,
    statusLoading: status.isLoading,
    loading: status.isLoading || digest.isLoading,
    error: status.error ?? digest.error ?? null,
    ...lists,
  };
}

export type Courier = ReturnType<typeof useCourier>;

export function CourierFrame({ icon, courier, needs = "digest", children }: { icon: LucideIcon; courier: Courier; needs?: "status" | "digest"; children: ReactNode }) {
  const loading = needs === "status" ? courier.statusLoading : courier.loading;
  return (
    <CardFrame icon={icon} loading={loading}>
      {courier.accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{courier.error ? `Could not load your mail: ${errorText(courier.error)}` : "Connect Gmail or Outlook in The Courier to fill this card."}</p>
      ) : needs === "digest" && courier.error ? (
        <p className="text-sm text-muted-foreground">Could not load your mail. Refresh to try again.</p>
      ) : (
        children
      )}
    </CardFrame>
  );
}

interface MailListProps<T> extends CardProps {
  icon: LucideIcon;
  courier: Courier;
  items: readonly T[];
  unit: [one: string, many: string];
  empty?: string;
  line: (item: T) => ReactNode;
  row: (item: T) => ReactNode;
}

export function MailList<T>({ icon, courier, w, h, settings, items, unit, empty = `Nothing in the last ${courier.days} days.`, line, row }: MailListProps<T>) {
  return (
    <CourierFrame icon={icon} courier={courier}>
      {h === 1 ? (
        <CardSections
          w={w}
          h={h}
          max={settings.items as number}
          top={
            <p className="flex items-baseline gap-2">
              <AnimatedNumber className="text-3xl font-bold" value={items.length} />
              <span className="truncate text-sm text-muted-foreground">{unit[items.length === 1 ? 0 : 1]}</span>
            </p>
          }
          items={items}
          empty={empty}
          row={line}
        />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <LazyList rows={items.map(row)} className="h-full" />
      )}
    </CourierFrame>
  );
}
