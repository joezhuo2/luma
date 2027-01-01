import type { Transaction } from "@/contexts/AppContext";
import { useFinancialCategories } from "@/contexts/AppContext";
import { useVaultNotes } from "@/hooks/useVault";
import { amountLabel } from "@/lib/finance/finance";
import { CommandItem } from "@/components/ui/command";
import { BookOpen, CalendarDays, Mail, Wallet } from "lucide-react";
import { searchEvents, searchMail } from "@/lib/search/paletteSearch";
import { ITEM, ItemIcon, ResultGroup, ResultItem, shortDate } from "@/components/palette/parts";

export function TransactionResults({ matches, onOpen }: { matches: Transaction[]; onOpen: (tx: Transaction) => void }) {
  const financialCategories = useFinancialCategories();
  return (
    <ResultGroup heading="Financials">
      {matches.slice(0, 5).map((tx) => {
        const cat = financialCategories.find((c) => c.id === tx.categoryId);
        return (
          <CommandItem
            key={tx.id}
            value={`tx-${tx.name}-${cat?.name ?? ""}`}
            onSelect={() => onOpen(tx)}
            className={ITEM}
          >
            <ItemIcon icon={Wallet} alt />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{tx.name}</p>
              <p className="text-xs text-muted-foreground">
                {cat?.name ?? "Uncategorized"} ·{" "}
                <span data-private className={tx.type === "income" ? "text-emerald-400" : tx.type === "expense" ? "text-red-400" : "text-muted-foreground"}>
                  {amountLabel(tx)}
                </span>
              </p>
            </div>
          </CommandItem>
        );
      })}
    </ResultGroup>
  );
}

export function EventResults({ matches, onOpen }: { matches: ReturnType<typeof searchEvents>; onOpen: (event: ReturnType<typeof searchEvents>[number]) => void }) {
  return (
    <ResultGroup heading="The Horizon">
      {matches.map((event) => (
        <ResultItem
          key={event.id}
          value={`event-${event.id}`}
          onSelect={() => onOpen(event)}
          icon={CalendarDays}
          title={event.summary || "(No title)"}
          detail={[shortDate(event.startDate), event.startTime, event.location].filter(Boolean).join(" · ")}
        />
      ))}
    </ResultGroup>
  );
}

export function MailResults({ matches, onOpen }: { matches: ReturnType<typeof searchMail>; onOpen: (url: string) => void }) {
  return (
    <ResultGroup heading="The Courier">
      {matches.map((item) => (
        <ResultItem
          key={item.id}
          value={`mail-${item.id}`}
          onSelect={() => onOpen(item.url)}
          icon={Mail}
          title={item.subject || "(No subject)"}
          detail={[item.company ?? item.from, new Date(item.receivedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })].join(" · ")}
        />
      ))}
    </ResultGroup>
  );
}

export function NoteResults({ matches, onOpen }: { matches: NonNullable<ReturnType<typeof useVaultNotes>["data"]>["notes"]; onOpen: (path: string) => void }) {
  return (
    <ResultGroup heading="Vault Notes">
      {matches.map((note) => (
        <ResultItem
          key={note.path}
          value={`note-${note.title}-${note.tags.join("-")}-${note.path}`}
          onSelect={() => onOpen(note.path)}
          icon={BookOpen}
          title={note.title}
          detail={note.matchContext ?? (note.tags.length ? note.tags.join(" · ") : note.path)}
          open
        />
      ))}
    </ResultGroup>
  );
}
