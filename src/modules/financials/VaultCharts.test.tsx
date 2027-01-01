import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CardContext, type CardProps } from "@/components/cards/card";
import { CHART_STYLES_KEY, chartStyles } from "@/components/charts/chartStyles";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Transaction } from "@/contexts/AppContext";

const h = vi.hoisted(() => ({ transactions: [] as unknown[] }));
vi.mock("@/contexts/AppContext", () => ({
  useTransactions: (select: (t: unknown[]) => unknown) => select(h.transactions),
  useFinancialCategories: () => [{ id: "food", name: "Food", color: "red" }],
  useAppLoading: () => false,
}));
vi.mock("@/lib/finance/fx", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/finance/fx")>()), useUsdCad: () => 1.4 }));

const { CategoryChart, SavingsTrend } = await import("./VaultCharts");

const card = (label: string, Chart: ComponentType<CardProps>) => (
  <TooltipProvider>
    <CardContext.Provider value={{ label, title: label }}>
      <Chart w={2} h={1} settings={{ period: "all", currency: "ALL", items: 30 }} />
    </CardContext.Provider>
  </TooltipProvider>
);
const tx = (id: string, date: string): Transaction => ({ id, name: id, amount: 10, type: "expense", categoryId: "food", date });

beforeEach(() => {
  localStorage.clear();
  chartStyles._reset();
  h.transactions = [tx("a", "2026-12-01"), tx("b", "2026-12-09")];
});

describe("Vault charts", () => {
  it("remembers the picked style", () => {
    render(card("Net Savings Trend", SavingsTrend));
    fireEvent.click(screen.getByRole("button", { name: "Net Savings Trend chart style: Line" }));
    expect(screen.getByRole("radio", { name: "Line" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Dots" }));
    expect(screen.getByRole("radio", { name: "Dots" })).toBeChecked();
    expect(JSON.parse(localStorage.getItem(CHART_STYLES_KEY)!)).toEqual({ "vault-savings": "dots" });
  });

  it("uses the default when the saved style is broken", () => {
    localStorage.setItem(CHART_STYLES_KEY, '{"vault-spending":"ridgeline"}');
    chartStyles._reset();
    render(card("Spending Breakdown", CategoryChart));
    fireEvent.click(screen.getByRole("button", { name: "Spending Breakdown chart style: Radial" }));
    expect(screen.getByRole("radio", { name: "Radial" })).toBeChecked();
  });

  it("shows a message and no picker without transactions", () => {
    h.transactions = [];
    render(card("Net Savings Trend", SavingsTrend));
    expect(screen.getByText("No transactions in this period")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /chart style/ })).not.toBeInTheDocument();
  });
});
