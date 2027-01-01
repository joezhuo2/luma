import type { ComponentType } from "react";
import type { CardDef, CardField, CardProps } from "@/components/cards/card";
import type { CardSize } from "@/lib/cards/cardLayout";
import { INSIGHT_TABS, type InsightTab } from "./ledgerTabs";

type LedgerCard = "rules" | "stats" | "figures" | "cumulative" | "tickers" | "daily" | "benchmark" | "insights" | "trades";
type Cards = Record<LedgerCard, ComponentType<CardProps>> & { insight: ComponentType<CardProps & { tab: InsightTab }> };

const INSIGHT_SIZE: Record<InsightTab, CardSize> = {
  analysis: { w: 1, h: 2 },
  results: { w: 1, h: 2 },
  rules: { w: 2, h: 1 },
  missed: { w: 2, h: 1 },
  after: { w: 2, h: 1 },
  adherence: { w: 1, h: 2 },
  breakdown: { w: 2, h: 2 },
  fees: { w: 1, h: 2 },
  exposure: { w: 1, h: 2 },
};
const INSIGHT_NAME: Record<InsightTab, string> = {
  analysis: "Journal analysis",
  results: "R results",
  rules: "Rules followed",
  missed: "Missed trades",
  after: "After a loss",
  adherence: "Rule adherence",
  breakdown: "Breakdown",
  fees: "Fees and FX",
  exposure: "Open exposure",
};

const FOLLOW = { id: "page", label: "As the page" };

function scope(home: boolean): CardField[] {
  const first = home ? [] : [FOLLOW];
  return [
    {
      key: "period",
      type: "choice",
      label: "Period",
      options: [...first, { id: "all", label: "All time" }, { id: "ytd", label: "Year to date" }, { id: "90", label: "90 days" }, { id: "30", label: "30 days" }],
      default: home ? "all" : "page",
    },
    {
      key: "currency",
      type: "choice",
      label: "Currency",
      options: [...first, { id: "ALL", label: "All" }, { id: "USD", label: "USD" }, { id: "CAD", label: "CAD" }],
      default: home ? "ALL" : "page",
    },
  ];
}

export function ledgerCards({ insight: Insight, ...cards }: Cards, home = false): CardDef[] {
  const both = scope(home);
  const card = (id: LedgerCard, label: string, defaultSize: CardSize, rest: Partial<CardDef> = {}): CardDef => {
    const Card = cards[id];
    return { id, label, defaultSize, pinnable: true, settings: both, render: (props) => <Card {...props} />, ...rest };
  };
  return [
    card("rules", "Rules today", { w: 1, h: 1 }, { settings: undefined }),
    card("stats", "Results", { w: 2, h: 1 }, { pinSize: { w: 1, h: 1 }, settings: [...both, { key: "months", type: "switch", label: "P/L by month", default: true, when: ({ w, h }) => w > 1 && h > 1 }] }),
    card("figures", "Risk and discipline", { w: 3, h: 1 }, { pinSize: { w: 1, h: 1 }, settings: [...both, { key: "histogram", type: "switch", label: "Results in R", default: true, when: ({ w, h }) => w > 1 && h > 1 }] }),
    card("cumulative", "Cumulative P/L", { w: 2, h: 1 }),
    card("tickers", "P/L by ticker", { w: 1, h: 2 }, { settings: [...both, { key: "items", type: "number", label: "Tickers at most", min: 1, max: 20, default: 10 }] }),
    card("daily", "Daily P/L", { w: 2, h: 1 }, {
      settings: [
        {
          key: "weeks",
          type: "choice",
          label: "Weeks",
          options: [
            { id: "13", label: "13" },
            { id: "26", label: "26" },
            { id: "52", label: "52" },
          ],
          default: "26",
        },
        both[1],
      ],
    }),
    card("benchmark", "Benchmark", { w: 3, h: 1 }, { minSize: { w: 1, h: 1 }, pinSize: { w: 2, h: 1 } }),
    card("insights", "Journal insights", { w: 3, h: 2 }, { minSize: { w: 1, h: 2 }, pinSize: { w: 2, h: 2 } }),
    card("trades", "Trades", { w: 3, h: 3 }, { minSize: { w: 1, h: 2 }, pinSize: { w: 2, h: 2 } }),
    ...INSIGHT_TABS.map(
      ({ id }): CardDef => ({
        id: `insight-${id}`,
        label: INSIGHT_NAME[id],
        defaultSize: INSIGHT_SIZE[id],
        startHidden: true,
        pinnable: true,
        settings: id === "fees" ? [both[1]] : both,
        render: (props) => <Insight {...props} tab={id} />,
      }),
    ),
  ];
}
