import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render as renderBare, screen, waitFor } from "@testing-library/react";
import type { Transaction } from "@/contexts/AppContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { appUi } from "@/lib/app/appUi";

const tx = (over: Partial<Transaction> & Pick<Transaction, "id" | "name">): Transaction => ({
  amount: 10,
  type: "expense",
  categoryId: "c1",
  date: "2026-06-10",
  ...over,
});

const transactions: Transaction[] = [
  tx({ id: "t1", name: "Coffee beans", categoryId: "gone" }),
  tx({ id: "t2", name: "Old rent", date: "2026-01-05" }),
  tx({ id: "t3", name: "Groceries", date: "2026-06-12" }),
  tx({ id: "t4", name: "Hydro", date: "2026-06-01", sourceId: "mail:1", linkedId: "plaid:p1" }),
  tx({ id: "t5", name: "Netflix", date: "2026-06-11", currency: "USD" }),
];

const updateTransaction = vi.fn();
const deleteTransaction = vi.fn();
const addTransaction = vi.fn();
const skip = vi.fn();
const linkAdd = vi.hoisted(() => vi.fn(async () => true));
const recurring = [{ id: "r1", name: "Phone plan" }];

vi.mock("@/contexts/AppContext", () => ({
  useTransactions: (select?: (t: Transaction[]) => unknown) => (select ? select(transactions) : transactions),
  useFinancialCategories: () => categories,
  useAppLoading: () => false,
  useAppActions: () => ({ addTransaction, updateTransaction, deleteTransaction }),
}));
vi.mock("@/lib/finance/fx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/finance/fx")>()),
  useUsdCad: () => 1.4,
}));

const categories = [{ id: "c1", name: "Food", color: "red", budget: null }];

vi.mock("@/hooks/useItemLinks", () => ({ useLinkActions: () => ({ add: linkAdd }) }));
vi.mock("@/components/links/Related", () => ({ RelatedList: ({ item }: { item: { id: string } }) => <section aria-label="Related">{item.id}</section>, ItemActions: () => null }));
vi.mock("@/hooks/useFinance", () => ({
  useFinanceQuery: () => ({ data: { recurring }, isLoading: false }),
  useFinance: () => ({ accounts: [], recurring: [], rules: [], goals: [], skips: [] }),
  useFinanceActions: () => ({ save: vi.fn(), remove: vi.fn(), skip }),
}));

vi.mock("./VaultCharts", () => ({
  CashFlowChart: () => null,
  CategoryChart: () => null,
  SavingsTrend: () => null,
}));
vi.mock("./VaultPanels", () => ({
  AccountsCard: () => null,
  BudgetsCard: () => null,
  GoalsCard: () => null,
  UpcomingCard: () => null,
}));
vi.mock("./VaultDialogs", () => ({
  CsvImportDialog: () => null,
  ReceiptDialog: () => null,
  RecurringDialog: ({ open }: { open: boolean }) => (open ? <p data-item="subscription:rec:r1">Recurring dialog</p> : null),
  RulesDialog: () => null,
}));
vi.mock("@/components/ItemNoteLink", () => ({ ItemNoteLink: () => null }));
vi.mock("@/components/views/CategoryManager", () => ({ default: () => null }));
vi.mock("@/hooks/useBanks", () => ({
  useBankStatus: () => ({ data: undefined }),
  useBankSync: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("./useMailSync", () => ({ useMailSync: () => ({ isPending: false, mutate: vi.fn() }) }));

import FinancialsPage from "./FinancialsPage";
import TransactionDrawer from "./TransactionDrawer";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: TooltipProvider });

describe("FinancialsPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-15T12:00:00"));
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
    appUi.setDraft(null);
    appUi.setOpenItem(null);
  });

  const source = { kind: "mail" as const, id: "a:1", title: "Your order" };
  const fromMail = () => appUi.setDraft({ target: "transaction", source, fields: { name: "Your order", amount: "24.5", type: "expense", date: "2026-06-09", currency: "USD" } });

  it("fills the form from another item, and links it only once it is saved", async () => {
    addTransaction.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    fromMail();
    render(<TransactionDrawer onClose={() => {}} />);
    expect(screen.getByLabelText("Description")).toHaveValue("Your order");
    expect(screen.getByLabelText("Amount")).toHaveValue(24.5);
    expect(screen.queryByRole("region", { name: "Related" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add Transaction" }));
    await act(async () => {});
    expect(linkAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add Transaction" }));
    await waitFor(() => expect(linkAdd).toHaveBeenCalledTimes(1));
    const made = addTransaction.mock.calls[1][0];
    expect(made).toMatchObject({ name: "Your order", amount: 24.5, currency: "USD", date: "2026-06-09" });
    expect(linkAdd).toHaveBeenCalledWith({ kind: "transaction", id: made.id, title: "Your order" }, source);
  });

  it("saves and links nothing when a form filled from another item is closed", () => {
    fromMail();
    const { unmount } = render(<TransactionDrawer onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    unmount();
    expect(addTransaction).not.toHaveBeenCalled();
    expect(linkAdd).not.toHaveBeenCalled();
  });

  it("lists what a saved transaction is linked to", () => {
    render(<TransactionDrawer editingTransaction={transactions[2]} onClose={() => {}} />);
    expect(screen.getByRole("region", { name: "Related" })).toHaveTextContent("t3");
  });

  it("opens the recurring list for a subscription, and says when it is gone", async () => {
    render(<TooltipProvider><FinancialsPage /></TooltipProvider>);
    act(() => appUi.setOpenItem({ kind: "subscription", id: "rec:gone", title: "Old plan" }));
    expect(screen.queryByText("Recurring dialog")).toBeNull();
    act(() => appUi.setOpenItem({ kind: "subscription", id: "rec:r1", title: "Phone plan" }));
    expect(await screen.findByText("Recurring dialog")).toBeInTheDocument();
    expect(appUi.getState().openItem).toBeNull();
  });

  it("shows a transaction with a deleted category as Uncategorised", () => {
    render(<TooltipProvider><FinancialsPage /></TooltipProvider>);
    expect(screen.getByText("Coffee beans").parentElement).toHaveTextContent("Uncategorised");
    expect(document.body).not.toHaveTextContent("null");
  });

  it("does not list a transaction older than the default period", () => {
    render(<TooltipProvider><FinancialsPage /></TooltipProvider>);
    expect(screen.getByText("Groceries")).toBeInTheDocument();
    expect(screen.queryByText("Old rent")).not.toBeInTheDocument();
  });

  it("filters the list by the search box", () => {
    render(<TooltipProvider><FinancialsPage /></TooltipProvider>);
    fireEvent.change(screen.getByLabelText("Search transactions"), { target: { value: "grocer" } });
    expect(screen.getByText("Groceries")).toBeInTheDocument();
    expect(screen.queryByText("Coffee beans")).not.toBeInTheDocument();
  });

  it("deletes an imported transaction only after a confirm, and skips every id it was synced under", async () => {
    skip.mockResolvedValue(true);
    render(<TooltipProvider><FinancialsPage /></TooltipProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Delete Hydro" }));
    expect(deleteTransaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleteTransaction).toHaveBeenCalledWith("t4"));
    expect(skip.mock.calls.flat()).toEqual(["mail:1", "plaid:p1"]);
  });

  it("filters the page by currency with the All / USD / CAD bar", () => {
    render(<TooltipProvider><FinancialsPage /></TooltipProvider>);
    fireEvent.click(screen.getByRole("radio", { name: "USD" }));
    expect(screen.getByText("Netflix")).toBeInTheDocument();
    expect(screen.queryByText("Groceries")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "CAD" }));
    expect(screen.queryByText("Netflix")).not.toBeInTheDocument();
    expect(screen.getByText("Groceries")).toBeInTheDocument();
  });

  it("shows a USD transaction's CAD amount and flips its currency from the badge", () => {
    render(<TooltipProvider><FinancialsPage /></TooltipProvider>);
    expect(screen.getByText("≈ $14.00 CAD")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch Netflix to CAD" }));
    expect(updateTransaction).toHaveBeenCalledWith("t5", { currency: "CAD" });
    fireEvent.click(screen.getByRole("button", { name: "Switch Groceries to USD" }));
    expect(updateTransaction).toHaveBeenCalledWith("t3", { currency: "USD" });
  });

  it("keeps the drawer submit disabled for a zero or negative amount", () => {
    render(<TransactionDrawer onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Lunch" } });
    const submit = screen.getByRole("button", { name: "Add Transaction" });
    for (const value of ["0", "-5", ""]) {
      fireEvent.change(screen.getByLabelText("Amount"), { target: { value } });
      expect(submit).toBeDisabled();
    }
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "12.5" } });
    expect(submit).toBeEnabled();
  });

  it("adds one transaction for a double click, and keeps the drawer open when the save fails", async () => {
    addTransaction.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onClose = vi.fn();
    render(<TransactionDrawer onClose={onClose} />);
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Lunch" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "12.5" } });
    const submit = screen.getByRole("button", { name: "Add Transaction" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await act(async () => {});
    expect(addTransaction).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(addTransaction).toHaveBeenCalledTimes(2);
  });
});
