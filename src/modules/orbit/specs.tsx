import type { ComponentType } from "react";
import type { CardDef, CardField, CardProps } from "@/components/cards/card";
import type { CardSize } from "@/lib/cardLayout";
import { chartField, DAILY, PAIRS, PARTS } from "@/lib/chartField";
import type { ReviewKind } from "@/lib/orbitReview";

const big = ({ w, h }: CardSize) => w * h > 1;
const wideOrTall = (min: number) => ({ w, h }: CardSize) => w * h >= min;

const items = (max: number, when?: CardField["when"], label = "Most rows"): CardField => ({ key: "items", type: "number", label, min: 1, max, default: max, when });
const part = (key: string, label: string, when?: CardField["when"], on = true): CardField => ({ key, type: "switch", label, default: on, when });
const period = (when?: CardField["when"], ...kinds: ReviewKind[]): CardField => ({
  key: "period",
  type: "choice",
  label: "Period",
  when,
  options: [
    { id: "weekly", label: "Week" },
    { id: "monthly", label: "Month" },
    { id: "yearly", label: "Year" },
  ].filter((o) => kinds.includes(o.id as ReviewKind)),
  default: "weekly",
});
const ANY = period(undefined, "weekly", "monthly", "yearly");
const SHORT = period(undefined, "weekly", "monthly");

const tasksChart = chartField(PARTS, "bars", { key: "chart", label: "Chart style" });

const SPECS = {
  "day-draft": { label: "Written for you", defaultSize: { w: 3, h: 2 }, minSize: { w: 1, h: 2 }, first: true },
  today: {
    label: "Today",
    defaultSize: { w: 3, h: 2 },
    minSize: { w: 1, h: 2 },
    settings: [part("sleep", "Sleep times"), part("habitNotes", "Habit notes"), part("trading", "Trading notes")],
  },
  habits: {
    label: "Habits",
    defaultSize: { w: 3, h: 1 },
    settings: [period(({ h }) => h > 1, "weekly", "monthly"), items(20, ({ w, h }) => h === 1 && w < 3)],
  },
  "mood-year": {
    label: "Year of moods",
    defaultSize: { w: 3, h: 3 },
    minSize: { w: 2, h: 2 },
    first: true,
    settings: [part("months", "Average per month", ({ w }) => w === 3, false)],
  },
  tasks: {
    label: "Tasks",
    defaultSize: { w: 2, h: 2 },
    settings: [ANY, { ...tasksChart, options: [{ id: "rings", label: "Rings" }, ...tasksChart.options], default: "rings" }, part("names", "Task names", big), items(20, big, "Most names")],
  },
  focus: {
    label: "Focus",
    defaultSize: { w: 1, h: 2 },
    settings: [
      ANY,
      chartField(DAILY, "bars"),
      part("split", "Focus per task", big),
      chartField(PARTS, "radial", { key: "splitStyle", label: "Focus per task style", when: big }),
      items(20, big, "Most tasks"),
    ],
  },
  finished: { label: "Finished", defaultSize: { w: 2, h: 2 }, settings: [ANY, items(20)] },
  money: {
    label: "Money",
    defaultSize: { w: 1, h: 2 },
    settings: [ANY, chartField(PAIRS, "bars"), part("budgets", "Budgets", big), items(20, big, "Most budgets")],
  },
  trends: {
    label: "Trends",
    defaultSize: { w: 1, h: 2 },
    settings: [
      ANY,
      {
        key: "against",
        type: "choice",
        label: "Compare with",
        options: [
          { id: "both", label: "Both" },
          { id: "last", label: "Last period" },
          { id: "average", label: "Average" },
        ],
        default: "both",
      },
      items(8),
    ],
  },
  insights: { label: "Insights", defaultSize: { w: 1, h: 1 }, settings: [ANY, items(8)] },
  mood: {
    label: "Mood",
    defaultSize: { w: 1, h: 2 },
    settings: [SHORT, part("tags", "Most used tags"), part("habits", "Mood and habits", big), part("focus", "Mood and focus", big)],
  },
  sleep: {
    label: "Sleep",
    defaultSize: { w: 1, h: 2 },
    settings: [SHORT, chartField(DAILY, "bars"), part("links", "Mood, trading and focus", big), items(31, big, "Most nights")],
  },
  study: {
    label: "Study",
    defaultSize: { w: 1, h: 2 },
    settings: [ANY, chartField(DAILY, "bars"), part("topics", "Focus per topic", big), items(20, big, "Most topics")],
  },
  notes: { label: "Vault notes", defaultSize: { w: 1, h: 2 }, settings: [ANY, items(20)] },
  estimates: { label: "Estimates vs actual", defaultSize: { w: 1, h: 1 }, settings: [ANY, items(20)] },
  "habit-review": { label: "Habit review", defaultSize: { w: 3, h: 2 }, settings: [ANY, items(20), part("note", "Habit note", wideOrTall(2))] },
  agenda: {
    label: "Looking ahead",
    defaultSize: { w: 2, h: 2 },
    settings: [
      ANY,
      {
        key: "show",
        type: "choice",
        label: "Show",
        options: [
          { id: "all", label: "All" },
          { id: "event", label: "Events" },
          { id: "task", label: "Tasks" },
        ],
        default: "all",
      },
      items(20),
    ],
  },
  reflect: { label: "Reflect & export", defaultSize: { w: 1, h: 2 }, minSize: { w: 1, h: 2 }, settings: [ANY, part("prompts", "Prompts")] },
} satisfies Record<string, Omit<CardDef, "id" | "render" | "pinnable">>;

export type OrbitCardId = keyof typeof SPECS;

export const orbitCards = (parts: Record<OrbitCardId, ComponentType<CardProps>>): CardDef[] =>
  (Object.keys(SPECS) as OrbitCardId[]).map((id) => {
    const Part = parts[id];
    return { ...(SPECS[id] as Omit<CardDef, "id" | "render">), id, pinnable: true, render: (props) => <Part {...props} /> };
  });
