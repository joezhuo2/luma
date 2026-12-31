import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Transaction } from "@/contexts/AppContext";
import { TooltipProvider } from "@/components/ui/tooltip";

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

vi.mock("@/contexts/AppContext", () => ({
  useTransactions: (select?: (t: Transaction[]) => unknown) => (select ? select(transactions) : transactions),
  useFinancialCategories: () => categories,
  useAppLoading: () => false,
  useAppActions: () => ({ addTransaction, updateTransaction, deleteTransaction }),
}));
vi.mock("@/lib/fx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fx")>()),
  useUsdCad: () => 1.4,
}));

const categories = [{ id: "c1", name: "Food", color: "red", budget: null }];

vi.mock("@/hooks/useFinance", () => ({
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
  RecurringDialog: () => null,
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

describe("FinancialsPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-15T12:00:00"));
    vi.clearAllMocks();
  });
  afterEach(() => vi.useRealTimers());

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
