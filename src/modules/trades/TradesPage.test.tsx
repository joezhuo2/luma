import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Suspense, type ReactElement } from "react";
import { act, fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { arrange, cardLayouts, overlaps } from "@/lib/cards/cardLayout";
import { ledgerRead } from "@/lib/trades/ledgerRead";
import { ledgerSettings } from "@/lib/settings/ledgerSettings";
import type { TradeEvent, TradesData } from "@/lib/trades/trades";

const base = { source: "manual", status: "filled", account: "TFSA", orderType: "Limit", currency: "USD" } as const;
const events: TradeEvent[] = [
  { ...base, id: "b1", side: "buy", symbol: "NVDA", quantity: 2, price: 100, total: 200, time: "2026-01-05T15:00:00.000Z" },
  { ...base, id: "s1", side: "sell", symbol: "NVDA", quantity: 2, price: 150, total: 300, time: "2026-01-12T15:00:00.000Z" },
  { ...base, id: "s2", side: "sell", symbol: "AMD", quantity: 5, price: 80, total: 400, time: "2026-02-02T15:00:00.000Z" },
  {
    ...base,
    id: "o1",
    side: "buy",
    effect: "open",
    symbol: "APLD",
    option: { strike: 17, right: "put", expiry: "2099-10-30" },
    quantity: 3,
    price: 0.5,
    total: 150,
    time: "2026-03-02T15:00:00.000Z",
  },
];

const data: TradesData = {
  events,
  fx: [],
  dividends: [],
  journal: { b1: { grade: "A", followedRules: true, tags: [], updatedAt: "2026-01-12T15:00:00.000Z" } },
  missed: [
    {
      id: "missed:1",
      taken: false,
      kind: "skipped",
      symbol: "TSLA",
      side: "buy",
      quantity: 10,
      entryPrice: 200,
      exitPrice: 230,
      currency: "USD",
      enteredAt: "2026-02-10",
      exitedAt: "2026-02-12",
      journal: { tags: [], stop: 190, followedRules: true },
      updatedAt: "2026-02-12T00:00:00.000Z",
    },
  ],
  sectors: {},
  lastSync: null,
  errors: [],
  connected: true,
};

vi.mock("@/hooks/useTrades", () => ({
  useTrades: () => ({ data, isLoading: false, isError: false, error: null }),
  useTradesSync: () => ({ sync: vi.fn(), isPending: false, error: null }),
  useImportTradesCsv: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTradeEvent: () => ({ mutate: vi.fn(), isPending: false }),
  useAddTradeEvent: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTradeEvent: () => ({ mutate: vi.fn(), isPending: false }),
  useSaveTradeJournal: () => ({ mutate: vi.fn(), isPending: false }),
  useSaveSector: () => ({ mutate: vi.fn(), isPending: false }),
  useAddMissedTrade: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateMissedTrade: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteMissedTrade: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/components/ItemNoteLink", () => ({ ItemNoteLink: () => null }));
vi.mock("@/components/links/Related", () => ({ RelatedList: ({ item }: { item: { id: string } }) => <section aria-label="Related">{item.id}</section>, ItemActions: () => null }));

import { appUi } from "@/lib/app/appUi";
import PINNED from "./cards";
import { cumulativeData, dailyData, tickerData } from "./TradesCharts";
import TradesPage from "./TradesPage";
import { ledgerView, NO_FILTER } from "./ledgerView";

const realMatch = window.matchMedia;
const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-card="${id}"]`)!);
const place = (id: string, w: number, h: number) => act(() => cardLayouts.place("trades", { [id]: { x: 0, y: 40, w, h } }));

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  ledgerRead._reset();
  ledgerSettings._reset();
  cardLayouts._reset();
  window.matchMedia = ((query: string) => ({ ...realMatch(query), matches: true })) as typeof window.matchMedia;
});

afterEach(() => {
  window.matchMedia = realMatch;
});

describe("TradesPage", () => {
  it("opens the trade another section asked for", async () => {
    const { id } = data.events[0];
    render(<TradesPage />);
    act(() => appUi.setOpenItem({ kind: "trade", id: "gone", title: "Old" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => appUi.setOpenItem({ kind: "trade", id, title: "Trade" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("region", { name: "Related" })).toHaveTextContent(id);
    expect(appUi.getState().openItem).toBeNull();
    act(() => {
      appUi.getState().opened!.leave!();
      appUi.setOpenItem({ kind: "trade", id: data.events[1].id, title: "Trade" });
    });
    await act(() => new Promise((done) => setTimeout(done, 250)));
    expect(screen.getByRole("region", { name: "Related" })).toHaveTextContent(data.events[1].id);
  });

  it("marks new fills as read from the button left of Sync", async () => {
    ledgerRead.markAll(Date.parse("2026-03-01T00:00:00Z"));
    render(<TradesPage />);
    const button = screen.getByRole("button", { name: "Mark all as read" });
    expect(button.nextElementSibling).toBe(screen.getByRole("button", { name: "Sync" }));
    expect(button).toBeEnabled();
    expect(screen.queryByRole("img", { name: "New fill" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Orders/ }));
    expect(await screen.findAllByRole("img", { name: "New fill" })).toHaveLength(1);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    await waitFor(() => expect(screen.queryByRole("img", { name: "New fill" })).not.toBeInTheDocument());
  });

  it("shows no unread marks for old fills on the first run", () => {
    render(<TradesPage />);
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
    expect(screen.queryByRole("img", { name: "New fill" })).not.toBeInTheDocument();
  });

  it("shows today's rules, where to set the account size, and the off state", () => {
    render(<TradesPage />);
    const card = screen.getByRole("group", { name: "Rules today" });
    expect(card).toHaveTextContent("0 of 2");
    expect(card).toHaveTextContent("set account size in Settings → The Ledger");
    expect(card).toHaveTextContent("No option trades today.");
    act(() => ledgerSettings.setRules({ on: false }));
    expect(card).toHaveTextContent("The rules check is off.");
  });

  it("shows the stats strip and the closed, incomplete and open positions", () => {
    render(<TradesPage />);
    expect(screen.getByRole("heading", { name: "The Ledger" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "USD statistics" })).toHaveTextContent("+US$100.00");
    expect(screen.getByRole("region", { name: "USD statistics" })).toHaveTextContent("1 closed trade");

    expect(screen.getByRole("button", { name: "NVDA" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add the missing buy" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Open/ }));
    expect(screen.getByRole("button", { name: /APLD \$17 Put/ })).toBeInTheDocument();
    expect(screen.getByText("Unrealized P/L needs live prices — not tracked.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Orders/ }));
    expect(screen.getAllByRole("button", { name: /Edit the .* order/ })).toHaveLength(4);
  });

  it("shows the grade and rules columns and filters the rows as you type", async () => {
    render(<TradesPage />);
    expect(screen.getByRole("columnheader", { name: "Grade" })).toBeInTheDocument();
    expect(within(screen.getByRole("tabpanel", { name: /Closed|Orders|Not taken/ })).getByRole("columnheader", { name: "Rules" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "A" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Followed rules" })).toBeInTheDocument();

    const search = screen.getByRole("searchbox", { name: "Search trades" });
    fireEvent.change(search, { target: { value: "grade>B rules:yes" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Add the missing buy" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "NVDA" })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "amd" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: "NVDA" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Add the missing buy" })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "rules:no" } });
    expect(await screen.findByText("No closed trades match these filters.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(await screen.findByRole("button", { name: "NVDA" })).toBeInTheDocument();
  });

  it("lists trades not taken in their own tab, badged and kept out of real stats", async () => {
    render(<TradesPage />);
    expect(screen.getByRole("region", { name: "USD statistics" })).toHaveTextContent("1 closed trade");
    expect(screen.queryByText("TSLA")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Not taken/ }));
    expect(await screen.findByText("TSLA")).toBeInTheDocument();
    expect(screen.getAllByText("Not taken").length).toBeGreaterThan(0);
    expect(within(screen.getByRole("tabpanel", { name: /Closed|Orders|Not taken/ })).getByText("+US$300.00")).toBeInTheDocument();
    expect(within(screen.getByRole("tabpanel", { name: /Closed|Orders|Not taken/ })).getByText("+3.00R")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log a trade not taken" })).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search trades" }), { target: { value: "missed:gut" } });
    expect(await screen.findByText("No trades not taken match this search.")).toBeInTheDocument();
  });

  it("shows the stats cards with missed trades and an unavailable benchmark outside the desktop app", async () => {
    render(<TradesPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Missed" }));
    expect(await screen.findByRole("region", { name: "Missed trades" })).toHaveTextContent("Valid signal skipped");
    expect(screen.getByRole("region", { name: "Missed trades" })).toHaveTextContent("+3.00R");
    fireEvent.click(screen.getByRole("tab", { name: "Rules" }));
    expect(await screen.findByRole("region", { name: "Rules followed" })).toHaveTextContent("rules:yes");
    expect(screen.queryByRole("region", { name: "Missed trades" })).not.toBeInTheDocument();
    expect(screen.getByText(/Benchmark unavailable/)).toBeInTheDocument();
  });

  it("moves between insight tabs with the arrow keys and keeps the Breakdown empty state in R", async () => {
    ledgerSettings.setUnit("r");
    render(<TradesPage />);
    const tab = (name: string) => screen.getByRole("tab", { name });
    fireEvent.keyDown(tab("Analysis"), { key: "ArrowLeft" });
    expect(tab("Exposure")).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(tab("Exposure"));
    fireEvent.click(tab("Breakdown"));
    expect(await screen.findByText("No trades to break down.")).toBeInTheDocument();
  });

  it("remembers the chosen insights tab and shows an empty state for a tab with no data", async () => {
    const view = render(<TradesPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Fees" }));
    expect(await screen.findByText("No fees or currency conversions found.")).toBeInTheDocument();
    view.unmount();
    render(<TradesPage />);
    expect(screen.getByRole("tab", { name: "Fees" })).toHaveAttribute("aria-selected", "true");
  });

  it("places every card by default without overlap, with each analysis tab hidden as a card", () => {
    const placed = arrange({ cards: {}, hidden: [], settings: {} }, PINNED);
    const rects = Object.values(placed);
    expect(Object.keys(placed)).toEqual(["rules", "stats", "figures", "cumulative", "tickers", "daily", "benchmark", "insights", "trades"]);
    expect(rects.some((a, i) => rects.slice(i + 1).some((b) => overlaps(a, b)))).toBe(false);
    expect(PINNED.filter((c) => c.startHidden)).toHaveLength(9);
  });

  it("shows an analysis tab as a card of its own", async () => {
    render(<TradesPage />);
    act(() => cardLayouts.show("trades", "insight-missed", arrange(cardLayouts.get("trades"), PINNED), { w: 2, h: 1 }));
    expect(await card("insight-missed").findByText(/Valid signal skipped/)).toBeInTheDocument();
  });

  it("keeps every figure on the page in one column, and more beside each when large", () => {
    render(<TradesPage />);
    place("figures", 1, 1);
    expect(card("figures").getByText("per trade")).toBeInTheDocument();
    expect(card("figures").getByText("Avg MFE")).toBeInTheDocument();
    expect(card("figures").queryByText(/Current streak/)).not.toBeInTheDocument();
    place("stats", 1, 1);
    expect(card("stats").getByText("Avg hold")).toBeInTheDocument();
    place("figures", 3, 2);
    expect(card("figures").getByText(/Current streak/)).toBeInTheDocument();
  });

  it("keeps the search and the open tab through a resize", async () => {
    render(<TradesPage />);
    const box = screen.getByRole("searchbox", { name: "Search trades" });
    fireEvent.change(box, { target: { value: "nvda" } });
    fireEvent.click(screen.getByRole("tab", { name: /Orders/ }));
    place("trades", 1, 4);
    expect(screen.getByRole("searchbox", { name: "Search trades" })).toBe(box);
    expect(box).toHaveValue("nvda");
    expect(screen.getByRole("tab", { name: /Orders/ })).toHaveAttribute("aria-selected", "true");
  });

  it("fills a pinned card without the page", async () => {
    const pinned = PINNED.find((c) => c.id === "stats")!;
    rtlRender(
      <TooltipProvider>
        <Suspense fallback="loading">{pinned.render({ w: 1, h: 1, settings: { period: "all", currency: "ALL", months: true } })}</Suspense>
      </TooltipProvider>,
    );
    expect((await screen.findAllByText(/US\$100\.00/))[0].closest("[data-private]")).toBeTruthy();
  });

  it("draws the same numbers as before on the shared charts", () => {
    const { counted } = ledgerView(data, NO_FILTER, "2026-03-05");
    expect(cumulativeData(counted, "USD")).toMatchObject({ keys: ["2026-01-12"], series: [{ values: [100] }] });
    expect(tickerData(counted, 10)).toMatchObject({ keys: ["NVDA"], series: [{ values: [100] }] });
    const daily = dailyData(counted, "USD", 26, "2026-03-05");
    expect(daily.keys[0]).toBe("2025-09-07");
    expect(daily.keys.at(-1)).toBe("2026-03-05");
    expect(daily.series[0].values.filter((v) => v !== null)).toEqual([100]);
    expect(daily.series[0].values[daily.keys.indexOf("2026-01-12")]).toBe(100);
  });
});
