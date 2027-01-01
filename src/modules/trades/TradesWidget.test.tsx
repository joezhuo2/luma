import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { toLocalDateStr } from "@/lib/utils";
import { TradesWidget } from "./TradesWidget";

const { positions } = vi.hoisted(() => ({ positions: [] as object[] }));
vi.mock("@/hooks/useTrades", () => ({ useTrades: (enabled = true) => ({ data: enabled ? { connected: false, events: [], journal: {} } : undefined }) }));
vi.mock("@/lib/native/platform", async (original) => ({ ...(await original<object>()), usesSidecar: () => true }));
vi.mock("@/lib/trades/tradeLedger", async (original) => ({ ...(await original<object>()), buildLedger: () => ({ positions }) }));

const trade = (id: number, currency: string, realizedPnl: number) => ({ id: `${id}`, symbol: `T${id}`, currency, realizedPnl, status: "closed", openedAt: toLocalDateStr(), closedAt: toLocalDateStr(), holdDays: 0 });

it("counts every closed trade, not only the ones it could list", () => {
  positions.splice(0, positions.length, ...Array.from({ length: 60 }, (_, i) => trade(i, "USD", 5)));
  render(<TradesWidget w={1} h={1} />);
  const rows = screen.getAllByText(/^T\d+$/).length;
  expect(screen.getByText(`+${60 - rows} more`)).toBeInTheDocument();
});

it("gives each currency its trades and win rate, and still says how many trades are left", () => {
  positions.splice(0, positions.length, trade(1, "USD", 5), trade(2, "USD", 5), trade(3, "CAD", 5), trade(4, "CAD", -5));
  render(<TradesWidget w={1} h={1} />);
  expect(screen.getAllByText(/^2 trades · .+ win rate$/)).toHaveLength(2);
  expect(screen.getAllByText(/^T\d$/)).toHaveLength(1);
  expect(screen.getByText("+3 more")).toBeInTheDocument();
});
