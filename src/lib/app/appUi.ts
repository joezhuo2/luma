/**
 * Transient UI state shared across views: which form or dialog is open, what
 * it is editing, and what the Archive should open. Never persisted.
 *
 * It used to live in AppContext beside the tasks and transactions, so typing
 * in Quick Add or opening a form re-rendered every `useApp()` consumer. Here
 * each component subscribes to the one field it reads (`useAppUi`), and the
 * setters are plain module functions, so calling one re-renders nothing that
 * does not read the field it changes.
 */

import type { BoxMode } from "@/lib/ai/oneBox";
import type { Item, ItemRef } from "@/lib/items/items";
import type { SendDraft } from "@/lib/items/sendTo";
import { useSyncExternalStore } from "react";
import type { Task, Transaction } from "@/contexts/AppContext";
import type { TabId } from "@/modules/registry";

export interface AppUiState {
  showTaskForm: boolean;
  editingTask: Task | null;
  formRuns: { task: number; transaction: number };
  showTransactionForm: boolean;
  editingTransaction: Transaction | null;
  /** Vault note the Archive page should open. */
  selectedNotePath: string | null;
  showQuickAdd: boolean;
  /** The one box, open inside the app with this text and side. */
  oneBox: { mode: BoxMode; text: string } | null;
  /** Seeds the Quick Add dialog, e.g. with whatever was typed in the palette. */
  quickAddDraft: string;
  /** Requests that the Horizon open its "New Event" form. */
  showEventForm: boolean;
  /** Where that form starts, e.g. a free slot found by the palette; null for today. */
  newEventSlot: { date: string; start: string; end: string } | null;
  /** Requests that the Horizon open this event's edit form, on its date. */
  openEvent: { id: string; calendarId: string; date: string } | null;
  /** Requests that Settings unfold, scroll to and flash this section. */
  settingsSection: string | null;
  /** Requests that the Courier search all mail for this. */
  mailSearch: string | null;
  /** Requests that the Observatory open a course tab, topic, Review or the inbox. */
  observatoryTarget: ObservatoryTarget | null;
  /** Requests that this item open on its own page. */
  openItem: ItemRef | null;
  /** Requests that the app show this page. */
  goTo: TabId | null;
  /** Fills the form this item was sent to. */
  draft: SendDraft | null;
  /** The item whose detail view is open, for the search bar. */
  opened: OpenedItem | null;
}

export interface OpenedItem { item: Item; leave?: () => boolean }

export interface ObservatoryTarget { code?: string; tab?: "Overview" | "Topics" | "Resources" | "Grades" | "AI"; topic?: string; resource?: string; page?: number; view?: "review" | "inbox" | "deepsky"; here?: boolean }

const initialState: AppUiState = {
  showTaskForm: false,
  editingTask: null,
  formRuns: { task: 0, transaction: 0 },
  showTransactionForm: false,
  editingTransaction: null,
  selectedNotePath: null,
  showQuickAdd: false,
  oneBox: null,
  quickAddDraft: "",
  showEventForm: false,
  newEventSlot: null,
  openEvent: null,
  settingsSection: null,
  mailSearch: null,
  observatoryTarget: null,
  openItem: null,
  goTo: null,
  draft: null,
  opened: null,
};

let state: AppUiState = initialState;
const listeners = new Set<() => void>();

function set<K extends keyof AppUiState>(key: K, value: AppUiState[K]) {
  if (Object.is(state[key], value)) return;
  state = { ...state, [key]: value };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const appUi = {
  getState: () => state,
  subscribe,

  startForm: (form: "task" | "transaction") => set("formRuns", { ...state.formRuns, [form]: state.formRuns[form] + 1 }),
  setShowTaskForm: (show: boolean) => set("showTaskForm", show),
  setEditingTask: (task: Task | null) => set("editingTask", task),
  setShowTransactionForm: (show: boolean) => set("showTransactionForm", show),
  setEditingTransaction: (tx: Transaction | null) => set("editingTransaction", tx),
  setSelectedNotePath: (path: string | null) => set("selectedNotePath", path),
  setShowQuickAdd: (show: boolean) => set("showQuickAdd", show),
  setQuickAddDraft: (text: string) => set("quickAddDraft", text),
  setOneBox: (box: AppUiState["oneBox"]) => set("oneBox", box),
  setShowEventForm: (show: boolean) => set("showEventForm", show),
  setNewEventSlot: (slot: AppUiState["newEventSlot"]) => set("newEventSlot", slot),
  setOpenEvent: (target: AppUiState["openEvent"]) => set("openEvent", target),
  setSettingsSection: (id: string | null) => set("settingsSection", id),
  setMailSearch: (text: string | null) => set("mailSearch", text),
  setObservatoryTarget: (target: ObservatoryTarget | null) => set("observatoryTarget", target),

  setOpenItem: (item: ItemRef | null) => set("openItem", item),
  setGoTo: (page: TabId | null) => set("goTo", page),
  setDraft: (draft: SendDraft | null) => set("draft", draft),
  setOpened: (opened: OpenedItem | null) => set("opened", opened),

  /** Back to nothing open. AppProvider calls it on sign-out. */
  reset() {
    if (state === initialState) return;
    state = initialState;
    listeners.forEach((l) => l());
  },
};

/**
 * Reads one slice of the UI state. The component re-renders only when the
 * selected value changes, so select a field (or a primitive derived from
 * one), not a new object.
 */
export function useAppUi<T>(selector: (s: AppUiState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}
