import { useEffect, useRef } from "react";
import { toast } from "@/lib/app/toast";
import type { Task, Transaction } from "@/contexts/AppContext";
import { appUi, useAppUi, type AppUiState, type OpenedItem } from "@/lib/app/appUi";
import { KINDS, toRef, type Item, type ItemKind, type ItemRef } from "@/lib/items/items";
import type { SendDraft } from "@/lib/items/sendTo";
import type { TabId } from "@/modules/registry";

export const pageOf = ({ kind, id }: ItemRef): TabId => (kind === "subscription" && id.startsWith("mail:") ? "mail" : KINDS[kind].page);

export const openItem = (item: ItemRef) => appUi.setOpenItem(toRef(item));

export const leaveWhen = (dirty: boolean, close: () => void) => () => {
  if (dirty) {
    toast("Save or discard your changes first");
    return false;
  }
  close();
  return true;
};

export function useOpenRequest(kind: ItemKind, open: (item: ItemRef) => void | (() => void), ready = true, prefix = "") {
  const asked = useAppUi((s) => (s.openItem?.kind === kind && s.openItem.id.startsWith(prefix) ? s.openItem : null));
  const latest = useRef(open);
  latest.current = open;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!asked || !ready) return;
    appUi.setOpenItem(null);
    stop.current?.();
    stop.current = latest.current(asked) || null;
  }, [asked, ready]);
  useEffect(() => () => stop.current?.(), []);
}

const open: OpenedItem[] = [];
const showLast = () => appUi.setOpened(open.at(-1) ?? null);

export function useOpened(item: Item | null, leave?: () => boolean) {
  const latest = useRef(leave);
  latest.current = leave;
  const mine = useRef<OpenedItem | null>(null);
  const text = item && JSON.stringify(item);
  const has = !!text;
  useEffect(() => {
    if (!text) return;
    const next = { item: JSON.parse(text) as Item, leave: () => latest.current?.() ?? true };
    const at = mine.current ? open.indexOf(mine.current) : -1;
    if (at < 0) open.push(next);
    else open[at] = next;
    mine.current = next;
    showLast();
  }, [text]);
  useEffect(() => {
    if (!has) return;
    return () => {
      const at = mine.current ? open.indexOf(mine.current) : -1;
      if (at >= 0) open.splice(at, 1);
      mine.current = null;
      showLast();
    };
  }, [has]);
}

type FormKind = "task" | "transaction" | "event";
const leaves = new Map<FormKind, () => boolean>();

export function useFormLeave(form: FormKind, leave: () => boolean) {
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    const ask = () => latest.current();
    leaves.set(form, ask);
    return () => {
      if (leaves.get(form) === ask) leaves.delete(form);
    };
  }, [form]);
}

export const leaveForm = (form: FormKind) => leaves.get(form)?.() ?? true;

export function openTask(task: Task | null, draft: SendDraft | null = null): boolean {
  const { showTaskForm, editingTask } = appUi.getState();
  if (showTaskForm) {
    if (!draft && editingTask?.id === task?.id) return true;
    if (!leaveForm("task")) return false;
  }
  appUi.setDraft(draft);
  appUi.setEditingTask(task);
  appUi.startForm("task");
  appUi.setShowTaskForm(true);
  return true;
}

export function openTransaction(transaction: Transaction | null, draft: SendDraft | null = null): boolean {
  const { showTransactionForm, editingTransaction } = appUi.getState();
  if (showTransactionForm) {
    if (!draft && editingTransaction?.id === transaction?.id) return true;
    if (!leaveForm("transaction")) return false;
  }
  appUi.setDraft(draft);
  appUi.setEditingTransaction(transaction);
  appUi.startForm("transaction");
  appUi.setShowTransactionForm(true);
  return true;
}

export function openEvent(event: NonNullable<AppUiState["openEvent"]>): boolean {
  if (!leaveForm("event")) return false;
  appUi.setOpenEvent(event);
  return true;
}
