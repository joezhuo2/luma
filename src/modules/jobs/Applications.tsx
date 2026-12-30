import { useDeferredValue, useEffect, useMemo, useRef, type ReactNode, type Ref } from "react";
import { ExternalLink, MailSearch, MessageCircleQuestion, Milestone, Search, X } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { PillTabs } from "@/components/ui/pill-tabs";
import { formatDay } from "@/lib/mail";
import { WAITING_LABEL } from "./model";
import { sortCards, STATE_LABEL, tabOf, type Card, type Tab } from "./tracker";
import { openLink, PROSE } from "./ui";

export type VoyageTab = Tab | "profile";
const TABS: { id: VoyageTab; label: string; empty: string }[] = [
  { id: "found", label: "Found", empty: "No open finds. Press Search to look for postings that fit you." },
  { id: "prepared", label: "Prepared", empty: "Nothing is waiting for you to submit. Press Apply to get forms filled in." },
  { id: "applied", label: "Applied", empty: "No applications are out." },
  { id: "interviews", label: "Interviews", empty: "No interviews yet." },
  { id: "offers", label: "Offers", empty: "No offers yet." },
  { id: "rejected", label: "Rejected", empty: "No rejections." },
  { id: "skipped", label: "Skipped", empty: "Nothing skipped." },
  { id: "profile", label: "Profile", empty: "Your profile is empty. Press Sync profile to fill it from GitHub, LinkedIn and your notes." },
];

export interface CardActions {
  open: (card: Card) => void;
  mail: (card: Card) => void;
  state: (card: Card) => void;
  ask: (card: Card) => void;
}

function Application({ card, spot, actions }: { card: Card; spot: boolean; actions: CardActions }) {
  const { job } = card;
  const waiting = job && job.status !== "closed" && job.waiting_on ? WAITING_LABEL[job.waiting_on] : "";
  const next = job && job.status !== "closed" ? job.next : "";
  const facts = [card.score !== null && `Score ${card.score}`, card.date && formatDay(card.date), card.source, card.state === "ghosted" && STATE_LABEL.ghosted].filter(Boolean).join(" · ");
  const body = (
    <>
      <span data-private className="block break-words text-sm font-medium">
        {card.company}
      </span>
      <span data-private className="block break-words text-xs text-muted-foreground">
        {[card.role || "No role written down", job?.contact].filter(Boolean).join(" · ")}
      </span>
    </>
  );
  return (
    <li data-card={card.key} className={`space-y-2 rounded-lg border border-border/50 bg-background/20 p-4 transition-shadow duration-300 ${spot ? "ring-2 ring-inset ring-primary/60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        {job ? (
          <button type="button" onClick={() => actions.open(card)} className="min-w-0 flex-1 basis-56 rounded-md text-left transition-colors hover:text-primary active:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
            {body}
          </button>
        ) : (
          <div className="min-w-0 flex-1 basis-56">{body}</div>
        )}
        <div className="flex shrink-0 items-center gap-1.5">
          <IconButton icon={ExternalLink} label="Open the posting" hint={card.url ? undefined : "No link is saved"} variant="ghost" aria-disabled={!card.url} className={card.url ? "" : "opacity-50"} onClick={() => card.url && openLink(card.url)} />
          <IconButton icon={MailSearch} label="Find in emails" variant="ghost" onClick={() => actions.mail(card)} />
          <IconButton icon={Milestone} label="Update state" variant="ghost" onClick={() => actions.state(card)} />
          <IconButton icon={MessageCircleQuestion} label="Ask about this posting" variant="ghost" onClick={() => actions.ask(card)} />
        </div>
      </div>
      <p className="break-words text-xs text-muted-foreground">
        {facts}
        {(waiting || next) && (
          <span className={job?.waiting_on === "me" ? "font-medium text-primary" : ""}>
            {facts && " · "}
            {waiting}
            {waiting && next && ": "}
            <span data-private>{next}</span>
          </span>
        )}
      </p>
      {card.notes && (
        <p data-private className="line-clamp-2 break-words text-xs" title={card.notes}>
          {card.notes}
        </p>
      )}
    </li>
  );
}

interface Props {
  cards: Card[];
  profile: string;
  tab: VoyageTab;
  onTab: (tab: VoyageTab) => void;
  query: string;
  onQuery: (query: string) => void;
  searchRef: Ref<HTMLInputElement>;
  front: string | null;
  spot: string | null;
  actions: CardActions;
  welcome: ReactNode;
}

export function Applications({ cards, profile, tab, onTab, query, onQuery, searchRef, front, spot, actions, welcome }: Props) {
  const box = useRef<HTMLElement>(null);
  const search = useDeferredValue(query.trim().toLowerCase());
  const counts = useMemo(() => {
    const n: Partial<Record<VoyageTab, number>> = {};
    for (const c of cards) n[tabOf(c)] = (n[tabOf(c)] ?? 0) + 1;
    return n;
  }, [cards]);
  const shown = useMemo(() => {
    if (tab === "profile") return [];
    const words = search.split(/\s+/).filter(Boolean);
    const hits = cards.filter((c) => {
      if (tabOf(c) !== tab) return false;
      const text = `${c.company} ${c.role} ${c.source} ${c.notes} ${c.job?.contact ?? ""} ${c.job?.next ?? ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    return sortCards(hits, tab);
  }, [cards, tab, search]);
  const list = useMemo(() => (front ? [...shown.filter((c) => c.key === front), ...shown.filter((c) => c.key !== front)] : shown), [shown, front]);

  useEffect(() => {
    if (spot) box.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [spot]);

  const { empty, label } = TABS.find((t) => t.id === tab) ?? TABS[0];
  const seen = new Map<string, number>();
  return (
    <section ref={box} aria-label="Applications" className="space-y-3">
      <PillTabs<VoyageTab> even label="Applications" pillId="voyage-tab-pill" value={tab} onChange={onTab} items={TABS.map((t) => ({ id: t.id, label: t.label, count: counts[t.id] }))} />
      <div key={tab} role="tabpanel" aria-label={label} className="glass-card flex h-[36rem] max-h-[80vh] flex-col gap-3 p-4">
        {tab !== "profile" && cards.length > 0 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              ref={searchRef}
              type="search"
              aria-label="Search applications"
              placeholder={`Search ${label.toLowerCase()} by company, role, contact or note`}
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              className="h-8 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => onQuery("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
        {tab === "profile" && profile.trim() ? (
          <div data-private tabIndex={0} className={`-mr-2 min-h-0 max-w-none flex-1 overflow-y-auto overscroll-auto rounded-lg pr-2 scrollbar-thin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${PROSE}`}>
            <Markdown>{profile}</Markdown>
          </div>
        ) : list.length ? (
          <LazyList
            key={`${search} ${front ?? ""}`}
            className="-mr-2 min-h-0 flex-1 space-y-3 pr-2"
            rows={list.map((c) => {
              const n = seen.get(c.key) ?? 0;
              seen.set(c.key, n + 1);
              return <Application key={`${c.key} ${n}`} card={c} spot={c.key === spot} actions={actions} />;
            })}
          />
        ) : cards.length === 0 && tab !== "profile" ? (
          welcome
        ) : (
          <p className="text-sm text-muted-foreground">{search && tab !== "profile" ? `Nothing under ${label} matches your search.` : empty}</p>
        )}
      </div>
    </section>
  );
}
