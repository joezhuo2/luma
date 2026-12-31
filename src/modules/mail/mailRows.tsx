import { useState, type ReactNode } from "react";
import { AnimatePresence, m } from "framer-motion";
import { ChevronDown, ExternalLink, ListPlus } from "lucide-react";
import { toast } from "sonner";
import { ItemNoteLink } from "@/components/ItemNoteLink";
import { mailItem } from "@/lib/itemSources";
import { useOpened } from "@/lib/openItem";
import { UnreadDot } from "@/components/ui/unread-dot";
import { useAppActions, useTaskCategories } from "@/contexts/AppContext";
import { mailTask, relativeDate, type MailItem } from "@/lib/mail";
import { isUnreadMail, useMailReadAt } from "@/lib/mailRead";
import { toLocalDateStr } from "@/lib/utils";
import { openMailLink, PANEL_ACTION } from "./courier";

interface ItemRowProps {
  detail?: boolean;
  item: MailItem;
  itemKey?: string;
  now: Date;
  showAccount: boolean;
  title?: string;
  note?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export function ItemRow({ item, itemKey, detail, now, showAccount, title, note, actions, children }: ItemRowProps) {
  const [open, setOpen] = useState(false);
  useOpened(open ? mailItem(item) : null);
  const readAt = useMailReadAt();
  const panelId = `mail-details-${item.id}`;
  const { addTask } = useAppActions();
  const categories = useTaskCategories();
  const makeTask = async () => {
    const task = mailTask(item, categories[0]?.id ?? "", toLocalDateStr());
    if (await addTask(task)) toast.success("Task added to The Engine", { description: `${task.name} · due ${task.endDate}` });
  };
  const details = [
    ...(title && !item.kept ? [{ label: "Email", value: item.subject || "(no subject)" }] : []),
    ...(item.details ?? []),
    ...(item.kept ? [] : [{ label: "From", value: item.fromAddress }]),
    { label: "Received", value: new Date(item.receivedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) },
  ];
  return (
    <li data-item={itemKey} className="[content-visibility:auto] [contain-intrinsic-size:auto_3.25rem]">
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
              {title || item.subject || "(no subject)"}
            </span>
            <UnreadDot label="New mail" unread={isUnreadMail(item, readAt)} />
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {note ?? (
              <>
                <span data-private>{item.from}</span> · {relativeDate(item.receivedAt, now)}
              </>
            )}
            {showAccount && <span data-private> · {item.account}</span>}
            {!item.confident && <span className="ml-1.5 rounded border border-border px-1 text-[11px] uppercase tracking-wide">unsure</span>}
          </p>
          {detail && !open && item.snippet && (
            <p data-private className="truncate text-xs text-muted-foreground/70">
              {item.snippet}
            </p>
          )}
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
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a href={item.url} target="_blank" rel="noreferrer" onClick={(e) => openMailLink(e, item.url)} className={PANEL_ACTION}>
                  Open email <ExternalLink className="w-3 h-3" aria-hidden />
                </a>
                <button type="button" onClick={() => void makeTask()} className={PANEL_ACTION}>
                  Make task <ListPlus className="w-3 h-3" aria-hidden />
                </button>
                {actions}
                <ItemNoteLink kind="mail" itemId={item.id} title={item.subject} meta={{ url: item.url }} />
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </li>
  );
}
