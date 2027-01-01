import type { ComponentType } from "react";
import type { CardDef, CardField, CardProps } from "@/components/cards/card";
import type { CardSize } from "@/lib/cards/cardLayout";
import { PERIODS } from "@/lib/finance/finance";

type VaultCard = "summary" | "cash-flow" | "spending" | "savings" | "budgets" | "upcoming" | "accounts" | "goals" | "transactions";

const tall = ({ h }: CardSize) => h > 1;
const FOLLOW = { id: "page", label: "As the page" };

function scope(home: boolean): CardField[] {
  const first = home ? [] : [FOLLOW];
  return [
    { key: "period", type: "choice", label: "Period", options: [...first, ...PERIODS.map((p) => ({ id: p.value, label: p.label }))], default: home ? "3m" : "page" },
    {
      key: "currency",
      type: "choice",
      label: "Currency",
      options: [...first, { id: "ALL", label: "All" }, { id: "USD", label: "USD" }, { id: "CAD", label: "CAD" }],
      default: home ? "ALL" : "page",
    },
  ];
}

export function vaultCards(cards: Record<VaultCard, ComponentType<CardProps>>, home = false): CardDef[] {
  const both = scope(home);
  const card = (id: VaultCard, label: string, defaultSize: CardSize, settings: CardField[], rest: Partial<CardDef> = {}): CardDef => {
    const Card = cards[id];
    return { id, label, defaultSize, pinnable: true, settings, render: (props) => <Card {...props} />, ...rest };
  };
  return [
    card("summary", "Summary", { w: 3, h: 1 }, [...both, { key: "compare", type: "switch", label: "Period before", default: true, when: ({ w }) => w > 1 }], { pinSize: { w: 1, h: 1 } }),
    card("cash-flow", "Cash Flow", { w: 2, h: 1 }, [...both, { key: "net", type: "switch", label: "Net line", default: true }]),
    card("spending", "Spending Breakdown", { w: 1, h: 2 }, [...both, { key: "items", type: "number", label: "Categories at most", min: 1, max: 30, default: 30 }]),
    card("savings", "Net Savings Trend", { w: 2, h: 1 }, both),
    card("budgets", "Budgets This Month", { w: 1, h: 2 }, [
      { key: "items", type: "number", label: "Budgets at most", min: 1, max: 30, default: 30 },
      {
        key: "order",
        type: "choice",
        label: "Order",
        options: [
          { id: "list", label: "As in Categories" },
          { id: "closest", label: "Closest to the limit" },
        ],
        default: "list",
      },
    ]),
    card("upcoming", "Upcoming", { w: 2, h: 2 }, [
      { key: "items", type: "number", label: "Items at most", min: 1, max: 50, default: 50 },
      {
        key: "within",
        type: "choice",
        label: "Due",
        options: [
          { id: "any", label: "Any day" },
          { id: "7", label: "In 7 days" },
          { id: "14", label: "In 14 days" },
          { id: "30", label: "In 30 days" },
        ],
        default: "any",
      },
      { key: "recurring", type: "switch", label: "Recurring", default: true },
      { key: "bills", type: "switch", label: "Bills from mail", default: true },
      { key: "cards", type: "switch", label: "Card payments", default: true },
    ]),
    card("accounts", "Accounts", { w: 2, h: 2 }, [
      { key: "chart", type: "switch", label: "Net worth chart", default: true, when: tall },
      { key: "form", type: "switch", label: "Add accounts and banks", default: true, when: tall },
    ]),
    card("goals", "Savings Goals", { w: 1, h: 2 }, [{ key: "form", type: "switch", label: "Add a goal", default: true, when: tall }]),
    card(
      "transactions",
      "Transactions",
      { w: 3, h: 3 },
      [
        ...both,
        {
          key: "type",
          type: "choice",
          label: "Type",
          options: [
            { id: "all", label: "All" },
            { id: "expense", label: "Expenses" },
            { id: "income", label: "Income" },
            { id: "transfer", label: "Transfers" },
          ],
          default: "all",
        },
      ],
      { minSize: { w: 1, h: 2 }, pinSize: { w: 2, h: 2 } },
    ),
  ];
}

export const wishlistCards = (Card: ComponentType<CardProps>): CardDef[] => [
  {
    id: "wishlist",
    label: "Wishlist",
    defaultSize: { w: 3, h: 3 },
    minSize: { w: 1, h: 2 },
    pinnable: true,
    pinSize: { w: 1, h: 1 },
    settings: [
      { key: "pictures", type: "switch", label: "Pictures", default: true },
      { key: "history", type: "switch", label: "Lowest and highest price", default: true },
      { key: "notes", type: "switch", label: "Notes", default: true },
    ],
    render: (props) => <Card {...props} />,
  },
];

export const wishlistPin = (Card: ComponentType<CardProps>): CardDef => ({
  id: "wishlist",
  label: "Wishlist",
  defaultSize: { w: 1, h: 1 },
  pinnable: true,
  settings: [
    { key: "items", type: "number", label: "Items at most", min: 1, max: 30, default: 10 },
    { key: "deals", type: "switch", label: "Only discounts and targets reached", default: false },
  ],
  render: (props) => <Card {...props} />,
});
