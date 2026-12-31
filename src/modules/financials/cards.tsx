import { lazyCard } from "@/components/cards/lazyCard";
import { vaultCards, wishlistPin } from "./specs";

const charts = () => import("./VaultCharts");
const panels = () => import("./VaultPanels");

export default [
  ...vaultCards(
    {
      summary: lazyCard(() => import("./SummaryCard")),
      "cash-flow": lazyCard(() => charts().then((m) => ({ default: m.CashFlowChart }))),
      spending: lazyCard(() => charts().then((m) => ({ default: m.CategoryChart }))),
      savings: lazyCard(() => charts().then((m) => ({ default: m.SavingsTrend }))),
      budgets: lazyCard(() => panels().then((m) => ({ default: m.BudgetsCard }))),
      upcoming: lazyCard(() => panels().then((m) => ({ default: m.UpcomingCard }))),
      accounts: lazyCard(() => panels().then((m) => ({ default: m.AccountsCard }))),
      goals: lazyCard(() => panels().then((m) => ({ default: m.GoalsCard }))),
      transactions: lazyCard(() => import("./TransactionsCard")),
    },
    true,
  ),
  wishlistPin(lazyCard(() => import("./wishlist/WishlistSummary"))),
];
