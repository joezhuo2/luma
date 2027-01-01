import { Briefcase, CalendarDays, CandlestickChart, CheckCircle2, FileText, Gift, GraduationCap, Mail, Megaphone, Repeat, Wallet, type LucideIcon } from "lucide-react";
import type { TabId } from "@/modules/registry";

export type ItemKind = "task" | "event" | "transaction" | "trade" | "mail" | "note" | "job" | "post" | "wish" | "subscription" | "topic";

export interface ItemRef {
  kind: ItemKind;
  id: string;
  title: string;
  meta?: Record<string, string>;
}

export interface ItemInfo {
  date?: string;
  time?: string;
  end?: string;
  amount?: number;
  currency?: string;
  url?: string;
  text?: string;
  spend?: boolean;
}

export interface Item extends ItemRef {
  info?: ItemInfo;
  fact?: string;
  at?: string;
  hidden?: boolean;
}

export const KINDS: Record<ItemKind, { label: string; plural: string; icon: LucideIcon; page: TabId }> = {
  task: { label: "Task", plural: "Tasks", icon: CheckCircle2, page: "tasks" },
  event: { label: "Event", plural: "Events", icon: CalendarDays, page: "calendar" },
  transaction: { label: "Transaction", plural: "Transactions", icon: Wallet, page: "financials" },
  trade: { label: "Trade", plural: "Trades", icon: CandlestickChart, page: "trades" },
  mail: { label: "Email", plural: "Emails", icon: Mail, page: "mail" },
  note: { label: "Note", plural: "Notes", icon: FileText, page: "archive" },
  job: { label: "Application", plural: "Applications", icon: Briefcase, page: "jobs" },
  post: { label: "Post", plural: "Posts", icon: Megaphone, page: "posts" },
  wish: { label: "Wishlist item", plural: "Wishlist", icon: Gift, page: "financials" },
  subscription: { label: "Subscription", plural: "Subscriptions", icon: Repeat, page: "financials" },
  topic: { label: "Subtopic", plural: "Subtopics", icon: GraduationCap, page: "observatory" },
};

export const ITEM_KINDS = Object.keys(KINDS) as ItemKind[];

export const isItemKind = (value: unknown): value is ItemKind => (ITEM_KINDS as unknown[]).includes(value);

export const itemKey = ({ kind, id }: Pick<ItemRef, "kind" | "id">) => `${kind}:${id}`;

export const noteTitle = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

export const noteRef = (path: string): ItemRef => ({ kind: "note", id: path, title: noteTitle(path) });

export const toRef = ({ kind, id, title, meta }: ItemRef): ItemRef => ({ kind, id, title, ...(meta && Object.keys(meta).length > 0 && { meta }) });
