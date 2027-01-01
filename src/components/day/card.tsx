import type { CardDef, CardProps } from "@/components/cards/card";
import { lazyCard } from "@/components/cards/lazyCard";
import { DAY_SECTIONS, SECTION_LABEL } from "@/lib/calendar/dayTimeline";

const DayCard = lazyCard<CardProps>(() => import("./DayCard"));

export const DAY_CARD: CardDef = {
  id: "day",
  label: "Today in order",
  defaultSize: { w: 1, h: 2 },
  settings: [
    ...DAY_SECTIONS.map((key) => ({ key, type: "switch" as const, label: SECTION_LABEL[key], default: true })),
    { key: "past", type: "switch", label: "Past items", default: true, when: ({ w, h }) => w * h > 1 },
  ],
  render: (card) => <DayCard {...card} />,
};
