import { useDeferredValue, useEffect, useRef, useState } from "react";
import { ExternalLink, Mail, Search, X } from "lucide-react";
import type { CardProps } from "@/components/cards/card";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { UnreadDot } from "@/components/ui/unread-dot";
import { useMailMessages } from "@/hooks/useMail";
import { appUi, useAppUi } from "@/lib/appUi";
import { relativeDate, type MailListItem } from "@/lib/mail";
import { isUnreadMail, useMailReadAt } from "@/lib/mailRead";
import { CourierFrame, errorText, openMailLink, useCourier } from "./courier";

let lastQuery = "";

function MailRow({ item, now, showAccount, snippet }: { item: MailListItem; now: Date; showAccount: boolean; snippet: boolean }) {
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
            {showAccount && <span data-private> · {item.account}</span>}
          </p>
          {snippet && item.snippet && (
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

export default function AllMailCard({ settings, home }: CardProps & { home?: boolean }) {
  const courier = useCourier();
  const { accounts, showAccount, now } = courier;
  const messages = useMailMessages(accounts);
  const asked = useAppUi((s) => s.mailSearch);
  const wanted = home ? null : asked;
  const [query, setQuery] = useState(home ? "" : (wanted ?? lastQuery));
  const searchBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (wanted === null) return;
    setQuery(wanted);
    appUi.setMailSearch(null);
    searchBox.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [wanted]);
  useEffect(() => {
    if (!home) lastQuery = query;
  }, [home, query]);
  const needle = useDeferredValue(query).trim().toLowerCase();
  const readAt = useMailReadAt();
  const items = (messages.data?.items ?? []).filter(
    (m) => (!settings.unread || isUnreadMail(m, readAt)) && (!needle || [m.from, m.fromAddress, m.subject, m.snippet].some((v) => v?.toLowerCase().includes(needle))),
  );

  return (
    <CourierFrame icon={Mail} courier={courier} needs="status">
      <div className="flex h-full flex-col gap-3">
        <div ref={searchBox} className="relative shrink-0 p-0.5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search mail"
            placeholder="Search all mail by sender, subject or text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {messages.isLoading ? (
          <SkeletonLines count={6} />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {messages.isError ? `Could not load your mail: ${errorText(messages.error)}` : needle ? "No emails match your search." : settings.unread ? "No unread emails." : "No emails cached yet."}
          </p>
        ) : (
          <LazyList
            key={needle}
            rows={items.map((m) => (
              <MailRow key={m.id} item={m} now={now} showAccount={showAccount} snippet={settings.snippet !== false} />
            ))}
            className="min-h-0 flex-1"
          />
        )}
      </div>
    </CourierFrame>
  );
}
