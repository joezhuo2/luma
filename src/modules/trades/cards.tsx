import { lazyCard } from "@/components/cards/lazyCard";
import { ledgerCards } from "./specs";

const charts = () => import("./TradesCharts");
const stats = () => import("./StatsCards");
const insights = () => import("./LedgerInsights");

export default ledgerCards(
  {
    rules: lazyCard(() => import("./RulesCard")),
    stats: lazyCard(() => stats().then((m) => ({ default: m.StatsCard }))),
    figures: lazyCard(() => stats().then((m) => ({ default: m.FiguresCard }))),
    cumulative: lazyCard(() => charts().then((m) => ({ default: m.CumulativeCard }))),
    tickers: lazyCard(() => charts().then((m) => ({ default: m.TickerCard }))),
    daily: lazyCard(() => charts().then((m) => ({ default: m.CalendarCard }))),
    benchmark: lazyCard(() => import("./BenchmarkCard")),
    insights: lazyCard(() => insights().then((m) => ({ default: m.InsightsCard }))),
    trades: lazyCard(() => import("./TradesListCard")),
    insight: lazyCard(() => insights().then((m) => ({ default: m.InsightCard }))),
  },
  true,
);
