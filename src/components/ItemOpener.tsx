import { useEffect } from "react";
import { toast } from "sonner";
import { useTasks, useTransactions } from "@/contexts/AppContext";
import { appUi, useAppUi } from "@/lib/appUi";
import { isInstalled } from "@/lib/installedModules";
import { KINDS } from "@/lib/items";
import { openExternal } from "@/lib/platform";
import { moduleById, type TabId } from "@/modules/registry";

export function ItemOpener({ onOpen }: { onOpen: (tab: TabId) => void }) {
  const asked = useAppUi((s) => s.openItem);
  const page = useAppUi((s) => s.goTo);
  const tasks = useTasks();
  const transactions = useTransactions();

  useEffect(() => {
    if (!page) return;
    appUi.setGoTo(null);
    onOpen(page);
  }, [page, onOpen]);

  useEffect(() => {
    if (!asked) return;
    const { kind, id, title, meta = {} } = asked;
    const target = kind === "subscription" && id.startsWith("mail:") ? "mail" : KINDS[kind].page;
    const done = () => appUi.setOpenItem(null);
    const gone = () => toast(`That ${KINDS[kind].label.toLowerCase()} no longer exists`);
    if (!isInstalled(target)) {
      done();
      toast.error(`Install ${moduleById[target].label} in Settings, Packages to open this`);
      return;
    }
    switch (kind) {
      case "task": {
        done();
        const task = tasks.find((t) => t.id === id);
        if (!task) return void gone();
        appUi.setDraft(null);
        appUi.setEditingTask(task);
        appUi.setShowTaskForm(true);
        return;
      }
      case "transaction": {
        done();
        const transaction = transactions.find((t) => t.id === id);
        if (!transaction) return void gone();
        appUi.setDraft(null);
        appUi.setEditingTransaction(transaction);
        appUi.setShowTransactionForm(true);
        return;
      }
      case "event":
        done();
        if (meta.calendarId && meta.date) appUi.setOpenEvent({ id, calendarId: meta.calendarId, date: meta.date });
        return onOpen(target);
      case "note":
        done();
        appUi.setSelectedNotePath(id);
        return onOpen(target);
      case "topic": {
        done();
        const [code, ...slug] = id.split("/");
        appUi.setObservatoryTarget({ code, tab: "Topics", topic: slug.join("/") });
        return onOpen(target);
      }
      case "mail":
        done();
        if (meta.url) return void openExternal(meta.url).catch(() => toast.error("Could not open the email"));
        appUi.setMailSearch(title);
        return onOpen(target);
      default:
        return onOpen(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  return null;
}
