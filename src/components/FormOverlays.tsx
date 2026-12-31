import { useEffect } from "react";
import { AnimatePresence } from "framer-motion";
import { appUi, useAppUi } from "@/lib/appUi";
import { recordRecent } from "@/lib/recents";
import { LazyTaskForm, LazyTransactionDrawer } from "@/lib/viewLoader";

const closeTaskForm = () => {
  appUi.setShowTaskForm(false);
  appUi.setEditingTask(null);
  if (appUi.getState().draft?.target === "task") appUi.setDraft(null);
};

const closeTransactionForm = () => {
  appUi.setShowTransactionForm(false);
  appUi.setEditingTransaction(null);
  if (appUi.getState().draft?.target === "transaction") appUi.setDraft(null);
};
export function TaskFormOverlay() {
  const show = useAppUi((s) => s.showTaskForm);
  const editingTask = useAppUi((s) => s.editingTask);
  const recentId = show ? editingTask?.id : undefined;
  useEffect(() => {
    if (recentId && editingTask) recordRecent({ kind: "task", id: recentId, title: editingTask.name });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentId]);
  return <AnimatePresence mode="wait">{show && <LazyTaskForm key={editingTask?.id ?? "new"} editingTask={editingTask} onClose={closeTaskForm} />}</AnimatePresence>;
}

export function TransactionFormOverlay() {
  const show = useAppUi((s) => s.showTransactionForm);
  const editingTransaction = useAppUi((s) => s.editingTransaction);
  return (
    <AnimatePresence mode="wait">
      {show && <LazyTransactionDrawer key={editingTransaction?.id ?? "new"} editingTransaction={editingTransaction} onClose={closeTransactionForm} />}
    </AnimatePresence>
  );
}
