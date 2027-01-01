import { CalendarPlus, CheckCircle2, Gift, Megaphone, MessageCircleQuestion, NotebookPen, Wallet, type LucideIcon } from "lucide-react";
import { appUi } from "@/lib/app/appUi";
import { isInstalled } from "@/lib/settings/installedModules";
import { KINDS, toRef, type Item, type ItemKind, type ItemRef } from "@/lib/items/items";
import { leaveForm, openTask, openTransaction } from "@/lib/items/openItem";
import { toLocalDateStr } from "@/lib/utils";
import type { TabId } from "@/modules/registry";

export interface DraftFields {
  task: { name: string; notes: string; startDate: string; endDate: string; startTime?: string; endTime?: string };
  event: { summary: string; description: string; date: string; start?: string; end?: string };
  note: { text: string; path: string };
  transaction: { name: string; amount: string; type: "expense"; date: string; currency: "CAD" | "USD" };
  wish: { name: string; url: string };
  post: { text: string };
}

export type DraftTarget = keyof DraftFields;
export type SendTarget = DraftTarget | "ask";
export type SendDraft = { [T in DraftTarget]: { target: T; source: ItemRef; fields: DraftFields[T] } }[DraftTarget];
export type DraftFor<T extends DraftTarget> = Extract<SendDraft, { target: T }>;

export const TARGETS: { id: SendTarget; label: string; icon: LucideIcon; page: TabId | null }[] = [
  { id: "task", label: "Make a task", icon: CheckCircle2, page: "tasks" },
  { id: "event", label: "Make an event", icon: CalendarPlus, page: "calendar" },
  { id: "note", label: "Make a note", icon: NotebookPen, page: "archive" },
  { id: "transaction", label: "Log a transaction", icon: Wallet, page: "financials" },
  { id: "wish", label: "Add to the wishlist", icon: Gift, page: "financials" },
  { id: "post", label: "Make a post idea", icon: Megaphone, page: "posts" },
  { id: "ask", label: "Ask Claude", icon: MessageCircleQuestion, page: null },
];

const FITS: Record<ItemKind, readonly SendTarget[]> = {
  task: ["event", "note", "wish", "post", "ask"],
  event: ["task", "note", "ask"],
  transaction: ["task", "note", "ask"],
  trade: ["task", "note", "post", "ask"],
  mail: ["task", "event", "note", "transaction", "wish", "ask"],
  note: ["task", "event", "post", "ask"],
  job: ["task", "event", "note", "ask"],
  post: ["task", "event", "ask"],
  wish: ["task", "note", "transaction", "ask"],
  subscription: ["task", "event", "transaction", "ask"],
  topic: ["task", "event", "note", "post", "ask"],
};

export const fits = (item: Item): SendTarget[] => FITS[item.kind].filter((t) => t !== "transaction" || item.kind !== "mail" || !!item.info?.spend);

export const targetsFor = (item: Item, { calendar }: { calendar: boolean }) =>
  TARGETS.filter((t) => fits(item).includes(t.id) && (t.id !== "event" || calendar) && (!t.page || isInstalled(t.page)));

const fileName = (title: string) =>
  title
    .replace(/[\\/:*?"<>|#^[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim() || "Note";

const origin = ({ kind, title, fact }: Item) => {
  if (kind !== "mail" || !fact) return `From ${KINDS[kind].label.toLowerCase()}: ${title}`;
  const sender = `Email from ${fact}`;
  return title === sender ? sender : `${sender}: ${title}`;
};

const about = (item: Item) => [origin(item), item.info?.url].filter(Boolean).join("\n");

const hourAfter = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h >= 23 ? "23:59" : `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

export function draftFor(target: DraftTarget, item: Item, today = toLocalDateStr()): SendDraft {
  const source = toRef(item);
  const info = item.info ?? {};
  const ahead = !!info.date && info.date >= today;
  const date = ahead ? info.date! : today;
  const time = ahead && info.time ? info.time : undefined;
  const name = item.title.slice(0, 200);
  switch (target) {
    case "task":
      return { target, source, fields: { name, notes: about(item), startDate: today, endDate: date, ...(time && { startTime: time, endTime: info.end && info.end > time ? info.end : hourAfter(time) }) } };
    case "event":
      return { target, source, fields: { summary: name, description: about(item), date, ...(time && { start: time, end: info.end && info.end > time ? info.end : hourAfter(time) }) } };
    case "note":
      return { target, source, fields: { text: [about(item), info.text].filter(Boolean).join("\n\n"), path: `${fileName(item.title)}.md` } };
    case "transaction": {
      const currency = info.currency === "USD" ? "USD" : "CAD";
      const foreign = !!info.amount && !!info.currency && info.currency !== currency;
      return { target, source, fields: { name: foreign ? `${name} (${info.amount} ${info.currency})` : name, amount: info.amount && !foreign ? String(info.amount) : "", type: "expense", currency, date: item.kind === "mail" && item.at ? toLocalDateStr(new Date(item.at)) : today } };
    }
    case "wish":
      return { target, source, fields: { name, url: item.kind === "mail" ? "" : (info.url ?? "") } };
    case "post":
      return { target, source, fields: { text: item.title } };
  }
}

export const question = (item: Item) => `About the ${KINDS[item.kind].label.toLowerCase()} "${item.title}"${item.fact ? ` (${item.fact})` : ""}: `;

export function sendTo(target: SendTarget, item: Item, leave?: () => boolean): boolean {
  if (leave && !leave()) return false;
  if (target === "ask") {
    appUi.setOneBox({ mode: "ask", text: question(item) });
    return true;
  }
  const draft = draftFor(target, item);
  if (draft.target === "task") return openTask(null, draft);
  if (draft.target === "transaction") return openTransaction(null, draft);
  if (draft.target === "event" && !leaveForm("event")) return false;
  appUi.setDraft(draft);
  switch (draft.target) {
    case "event": {
      const { date, start, end } = draft.fields;
      appUi.setNewEventSlot(start && end ? { date, start, end } : { date, start: "09:00", end: "10:00" });
      appUi.setShowEventForm(true);
      appUi.setGoTo("calendar");
      break;
    }
    case "note":
      appUi.setQuickAddDraft(draft.fields.text);
      appUi.setShowQuickAdd(true);
      break;
    case "wish":
      appUi.setGoTo("financials");
      break;
    case "post":
      appUi.setGoTo("posts");
  }
  return true;
}
