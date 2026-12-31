export type Section = "closed" | "open" | "missed" | "orders" | "tags" | "fx" | "dividends" | "acb" | "room";

export const SECTIONS: { id: Section; label: string }[] = [
  { id: "closed", label: "Closed" },
  { id: "open", label: "Open" },
  { id: "missed", label: "Not taken" },
  { id: "orders", label: "Orders" },
  { id: "tags", label: "Tags" },
  { id: "fx", label: "FX" },
  { id: "dividends", label: "Dividends" },
  { id: "acb", label: "ACB" },
  { id: "room", label: "Room" },
];

export const INSIGHT_TABS = [
  { id: "analysis", label: "Analysis" },
  { id: "results", label: "Results" },
  { id: "rules", label: "Rules" },
  { id: "missed", label: "Missed" },
  { id: "after", label: "After a loss" },
  { id: "adherence", label: "Adherence" },
  { id: "breakdown", label: "Breakdown" },
  { id: "fees", label: "Fees" },
  { id: "exposure", label: "Exposure" },
] as const;

export type InsightTab = (typeof INSIGHT_TABS)[number]["id"];
