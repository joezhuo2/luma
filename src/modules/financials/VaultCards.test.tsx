import { Suspense, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CardContext } from "@/components/cards/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Transaction } from "@/contexts/AppContext";
import { arrange, cardLayouts, overlaps, type CardValues } from "@/lib/cards/cardLayout";
import { periodBefore } from "@/lib/finance/finance";

const h = vi.hoisted(() => ({ transactions: [] as unknown[], accounts: [] as unknown[], goals: [] as unknown[] }));
vi.mock("@/contexts/AppContext", () => ({
  useTransactions: (select?: (t: unknown[]) => unknown) => (select ? select(h.transactions) : h.transactions),
  useFinancialCategories: () => [{ id: "food", name: "Food", color: "red", budget: 50 }, { id: "home", name: "Home", color: "blue", budget: 100 }],
  useAppLoading: () => false,
  useAppActions: () => ({ addTransaction: vi.fn(), updateTransaction: vi.fn(), deleteTransaction: vi.fn(), reloadData: vi.fn() }),
}));
vi.mock("@/lib/finance/fx", async (original) => ({ ...(await original<typeof import("@/lib/finance/fx")>()), useUsdCad: () => 1.4, useBaseTransactions: () => h.transactions }));
vi.mock("@/components/links/Related", () => ({ RelatedList: () => null, ItemActions: () => null }));
vi.mock("@/hooks/useItemLinks", () => ({ useLinkActions: () => ({ add: vi.fn() }) }));
vi.mock("@/hooks/useFinance", () => ({
  useFinanceQuery: () => ({ data: { recurring: [] }, isLoading: false }),
  useFinance: () => ({ accounts: h.accounts, recurring: [], rules: [], goals: h.goals, skips: [] }),
  useFinanceActions: () => ({ save: vi.fn(), remove: vi.fn(), skip: vi.fn() }),
}));
vi.mock("@/hooks/useBanks", () => ({ useBankStatus: () => ({ data: undefined }), useBankSync: () => ({ isPending: false, mutate: vi.fn() }) }));
vi.mock("./useMailSync", () => ({ useMailSync: () => ({ isPending: false, mutate: vi.fn() }) }));
vi.mock("./BankLinks", () => ({ BankLinks: () => null }));
vi.mock("./shared", async (original) => ({ ...(await original<typeof import("./shared")>()), useMailItems: () => [], useKnownSources: () => new Set<string>() }));
vi.mock("@/components/ItemNoteLink", () => ({ ItemNoteLink: () => null }));
vi.mock("./wishlist/WishlistView", () => ({ default: () => <p>The wishlist page</p> }));

import PINNED from "./cards";
import FinancialsPage from "./FinancialsPage";
import { vaultCards, wishlistCards } from "./specs";
import { vaultTab } from "./vaultTab";

const MONEY = PINNED.filter((c) => c.id !== "wishlist");
const realMatch = window.matchMedia;
const tx = (id: string, date: string, amount: number, over: Partial<Transaction> = {}): Transaction => ({ id, name: id, amount, type: "expense", categoryId: "food", date, ...over });
const wrap = (ui: ReactNode) => render(<TooltipProvider>{ui}</TooltipProvider>);
const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-card="${id}"]`)!);
const place = (id: string, w: number, high: number) => act(() => cardLayouts.place("financials", { [id]: { x: 0, y: 40, w, h: high } }));
const pin = (id: string, size: { w: number; h: number }, settings: CardValues, onOpen = vi.fn()) => {
  const def = PINNED.find((c) => c.id === id)!;
  wrap(
    <CardContext.Provider value={{ label: def.label, title: def.label, onOpen }}>
      <Suspense fallback="loading">{def.render({ ...size, settings })}</Suspense>
    </CardContext.Provider>,
  );
  return onOpen;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 5, 15, 12));
  localStorage.clear();
  cardLayouts._reset();
  vaultTab.set("money");
  window.matchMedia = ((query: string) => ({ ...realMatch(query), matches: true })) as typeof window.matchMedia;
  h.transactions = [tx("Groceries", "2026-06-10", 30), tx("Pay", "2026-06-01", 200, { type: "income" }), tx("Old rent", "2026-02-10", 80, { categoryId: "home" })];
  h.accounts = [{ id: "a", name: "Chequing", openingBalance: 100 }];
  h.goals = [{ id: "g", name: "Trip", target: 500, saved: 100, deadline: null, accountId: null }];
});

afterEach(() => {
  vi.useRealTimers();
  window.matchMedia = realMatch;
});

it("offers every home card from its page", () => {
  const onPage = [...vaultCards({} as Parameters<typeof vaultCards>[0]), ...wishlistCards(() => null)];
  expect(onPage.filter((c) => c.pinnable).map((c) => c.id)).toEqual(PINNED.map((c) => c.id));
});

it("places every card by default without overlap or gaps", () => {
  const placed = arrange({ cards: {}, hidden: [], settings: {} }, MONEY);
  const rects = Object.values(placed);
  expect(Object.keys(placed)).toEqual(["summary", "cash-flow", "spending", "savings", "budgets", "upcoming", "accounts", "goals", "transactions"]);
  expect(rects.some((a, i) => rects.slice(i + 1).some((b) => overlaps(a, b)))).toBe(false);
  expect(rects.reduce((sum, r) => sum + r.w * r.h, 0)).toBe(3 * Math.max(...rects.map((r) => r.y + r.h)));
});

it("shows everything of today's page at the default sizes", () => {
  wrap(<FinancialsPage />);
  for (const label of ["Income", "Spent", "Net", "Savings rate"]) expect(card("summary").getByText(label)).toBeInTheDocument();
  expect(card("budgets").getByRole("meter", { name: "Food budget used" })).toBeInTheDocument();
  expect(card("upcoming").getByRole("button", { name: "Manage" })).toBeInTheDocument();
  expect(card("accounts").getByLabelText("Account name")).toBeInTheDocument();
  expect(card("accounts").getByRole("button", { name: "Edit Chequing" })).toBeInTheDocument();
  expect(card("goals").getByLabelText("Goal name")).toBeInTheDocument();
  expect(card("transactions").getByText("Groceries")).toBeInTheDocument();
});

it("shows the key number small, and the months large", () => {
  wrap(<FinancialsPage />);
  place("summary", 1, 1);
  expect(card("summary").getAllByText("$170.00")[0].closest("[data-private]")).toBeTruthy();
  expect(card("summary").queryByText("Feb 2026")).toBeNull();
  place("summary", 3, 2);
  expect(card("summary").getByText("Feb 2026")).toBeInTheDocument();
  place("accounts", 1, 1);
  expect(card("accounts").queryByLabelText("Account name")).toBeNull();
  expect(card("accounts").getByText("Chequing")).toBeInTheDocument();
});

it("keeps typed text through a resize, hiding and a switch to the wishlist", async () => {
  wrap(<FinancialsPage />);
  const search = () => screen.getByRole("textbox", { name: "Search transactions" });
  fireEvent.change(search(), { target: { value: "groc" } });
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Savings" } });
  const before = search();
  place("transactions", 1, 4);
  expect(search()).toBe(before);
  place("accounts", 2, 1);
  place("accounts", 2, 2);
  expect(screen.getByLabelText("Account name")).toHaveValue("Savings");
  act(() => cardLayouts.hide("financials", "transactions", arrange(cardLayouts.get("financials"), MONEY)));
  act(() => cardLayouts.show("financials", "transactions", arrange(cardLayouts.get("financials"), MONEY)));
  expect(search()).toHaveValue("groc");
  fireEvent.click(screen.getByRole("tab", { name: "Wishlist" }));
  expect(await screen.findByText("The wishlist page")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Money" }));
  expect(search()).toHaveValue("groc");
  expect(screen.getByLabelText("Account name")).toHaveValue("Savings");
});

it("fills a pinned card without the page, with its own period, and opens the Money tab", async () => {
  vaultTab.set("wishlist");
  const onOpen = pin("transactions", { w: 2, h: 2 }, { period: "all", currency: "ALL", type: "expense" });
  expect((await screen.findByText("Old rent")).closest("[data-private]")).toBeTruthy();
  expect(screen.getByText("-$30.00")).toHaveAttribute("data-private");
  expect(screen.queryByText("Pay")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open Transactions" }));
  expect(onOpen).toHaveBeenCalled();
  expect(vaultTab.get()).toBe("money");
});

it("opens the Wishlist tab from the pinned wishlist", async () => {
  const onOpen = pin("wishlist", { w: 1, h: 1 }, { items: 10, deals: false });
  await screen.findByText(/Nothing on your wishlist/);
  fireEvent.click(screen.getByRole("button", { name: "Open Wishlist" }));
  await waitFor(() => expect(onOpen).toHaveBeenCalled());
  expect(vaultTab.get()).toBe("wishlist");
});

it("compares with the same days of the period before", () => {
  expect(periodBefore("month", "2026-03-31")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  expect(periodBefore("ytd", "2026-06-15")).toEqual({ from: "2025-01-01", to: "2025-06-15" });
  expect(periodBefore("all", "2026-06-15")).toBeNull();
});
