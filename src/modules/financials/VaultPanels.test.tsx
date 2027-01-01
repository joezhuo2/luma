import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render as renderBare, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: TooltipProvider });

const h = vi.hoisted(() => ({
  accounts: [] as unknown[],
  recurring: [] as unknown[],
  transactions: [] as unknown[],
  save: vi.fn(),
}));

vi.mock("@/contexts/AppContext", () => ({
  useTransactions: () => h.transactions,
  useFinancialCategories: () => [],
  useAppLoading: () => false,
  useAppActions: () => ({ addTransaction: vi.fn(), reloadData: vi.fn() }),
}));
vi.mock("@/hooks/useFinance", () => ({
  useFinance: () => ({ accounts: h.accounts, recurring: h.recurring, rules: [], goals: [], skips: [] }),
  useFinanceActions: () => ({ save: h.save, remove: vi.fn(), skip: vi.fn() }),
}));
vi.mock("@/lib/finance/fx", () => ({ useBaseTransactions: () => h.transactions }));
vi.mock("./BankLinks", () => ({ BankLinks: () => null }));
vi.mock("@/hooks/useBanks", () => ({ useBankStatus: () => ({ data: undefined }) }));
vi.mock("./VaultCharts", () => ({ NetWorthChart: () => null }));
vi.mock("./shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./shared")>()),
  useMailItems: () => [],
  useKnownSources: () => new Set<string>(),
}));

const { AccountsCard, UpcomingCard } = await import("./VaultPanels");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 12));
  Object.assign(h, { accounts: [], recurring: [], transactions: [] });
  h.save.mockReset().mockResolvedValue(true);
});

afterEach(() => vi.useRealTimers());

describe("AccountsCard credit card", () => {
  it("saves a payment due day for a new card", () => {
    render(<AccountsCard w={2} h={2} settings={{ chart: true, form: true }} />);
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Visa" } });
    fireEvent.change(screen.getByLabelText("Opening balance"), { target: { value: "0" } });
    expect(screen.queryByLabelText("Payment due day")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Credit card" }));
    const add = screen.getByRole("button", { name: "Add" });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Payment due day"), { target: { value: "0" } });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Payment due day"), { target: { value: "15" } });
    fireEvent.click(add);
    expect(h.save).toHaveBeenCalledWith("accounts", { name: "Visa", openingBalance: 0, dueDay: 15 });
  });

  it("clears the due day when the toggle is turned off", () => {
    h.accounts = [{ id: "v", name: "Visa", openingBalance: 0, dueDay: 15 }];
    render(<AccountsCard w={2} h={2} settings={{ chart: true, form: true }} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Visa" }));
    expect(screen.getByLabelText("Payment due day")).toHaveValue(15);
    fireEvent.click(screen.getByRole("switch", { name: "Credit card" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(h.save).toHaveBeenCalledWith("accounts", { id: "v", name: "Visa", openingBalance: 0, dueDay: null });
  });
});

describe("UpcomingCard card payments", () => {
  it("lists a card payment sorted by date with the amount owed", () => {
    h.accounts = [{ id: "v", name: "Visa", openingBalance: -250, dueDay: 12 }, { id: "c", name: "Chequing", openingBalance: 100 }];
    h.recurring = [
      { id: "r1", name: "Rent", amount: 900, type: "expense", categoryId: null, accountId: null, interval: "monthly", startDate: "2026-12-01", nextDate: "2027-01-01" },
      { id: "r2", name: "Gym", amount: 40, type: "expense", categoryId: null, accountId: null, interval: "monthly", startDate: "2026-12-10", nextDate: "2026-12-10" },
    ];
    render(<UpcomingCard w={2} h={2} settings={{ items: 50, within: "any", recurring: true, bills: true, cards: true }} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".font-medium")?.textContent)).toEqual(["Gym", "Visa", "Rent"]);
    expect(rows[1]).toHaveTextContent("Card payment");
    expect(rows[1]).toHaveTextContent("in 3 days");
    expect(rows[1]).toHaveTextContent("$250.00");
    expect(screen.queryByText("Chequing")).not.toBeInTheDocument();
  });
});
