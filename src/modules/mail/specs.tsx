import type { ComponentType } from "react";
import type { CardDef, CardField, CardProps } from "@/components/cards/card";

type MailCard = "headlines" | "all-mail" | "bills" | "subscriptions" | "orders" | "security" | "accounts";

const LIST = { minSize: { w: 1, h: 1 }, defaultSize: { w: 1, h: 2 }, pinnable: true };
const ITEMS: CardField = { key: "items", type: "number", label: "Items at most", min: 1, max: 20, default: 20, when: ({ h }) => h === 1 };
const part = (key: string, label: string): CardField => ({ key, type: "switch", label, default: true });

export function mailCards(cards: Record<MailCard, ComponentType<CardProps & { home?: boolean }>>, home = false): CardDef[] {
  const render = (id: MailCard) => {
    const Card = cards[id];
    return (props: CardProps) => <Card {...props} home={home} />;
  };
  return [
    {
      id: "headlines",
      label: "At a glance",
      defaultSize: { w: 3, h: 1 },
      pinSize: { w: 1, h: 1 },
      pinnable: true,
      settings: [
        part("bills", "Bills due in 7 days"),
        part("subscriptions", "Subscriptions"),
        part("orders", "Orders this week"),
        part("security", "Security alerts this week"),
        { ...part("next", "What comes next"), when: ({ w, h }) => w === 3 || h > 1 },
      ],
      render: render("headlines"),
    },
    {
      id: "all-mail",
      label: "All mail",
      defaultSize: { w: 3, h: 2 },
      minSize: { w: 1, h: 2 },
      pinSize: { w: 1, h: 2 },
      pinnable: true,
      settings: [{ key: "unread", type: "switch", label: "Unread only", default: false }, part("snippet", "First line of each mail")],
      render: render("all-mail"),
    },
    { id: "bills", label: "Bills & payments", ...LIST, settings: [part("overdue", "Overdue bills"), ITEMS], render: render("bills") },
    {
      id: "subscriptions",
      label: "Subscriptions",
      ...LIST,
      settings: [
        {
          key: "within",
          type: "choice",
          label: "Renews within",
          options: [
            { id: "0", label: "Any time" },
            { id: "30", label: "30 days" },
            { id: "7", label: "7 days" },
          ],
          default: "0",
        },
        ITEMS,
      ],
      render: render("subscriptions"),
    },
    { id: "orders", label: "Orders & deliveries", ...LIST, settings: [part("delivered", "Delivered orders"), ITEMS], render: render("orders") },
    {
      id: "security",
      label: "Security alerts",
      ...LIST,
      settings: [
        {
          key: "period",
          type: "choice",
          label: "Period",
          options: [
            { id: "0", label: "All" },
            { id: "30", label: "30 days" },
            { id: "7", label: "7 days" },
          ],
          default: "0",
        },
        ITEMS,
      ],
      render: render("security"),
    },
    { id: "accounts", label: "Accounts", defaultSize: { w: 2, h: 2 }, pinSize: { w: 1, h: 1 }, pinnable: true, render: render("accounts") },
  ];
}
