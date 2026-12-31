import { CardFrame } from "@/components/cards/CardFrame";
import type { CardDef } from "@/components/cards/card";
import { Repeat } from "lucide-react";
import { useToday } from "@/hooks/useToday";
import { HabitsToday } from "./HabitsToday";

function HabitsCard({ period }: { period: "weekly" | "monthly" }) {
  return (
    <CardFrame icon={Repeat}>
      <HabitsToday kind={period} today={useToday()} titled={false} />
    </CardFrame>
  );
}

export const HABITS_CARD: CardDef = {
  id: "habits",
  label: "Habits",
  defaultSize: { w: 1, h: 2 },
  pinnable: true,
  settings: [
    {
      key: "period",
      type: "choice",
      label: "Period",
      options: [
        { id: "weekly", label: "Week" },
        { id: "monthly", label: "Month" },
      ],
      default: "weekly",
    },
  ],
  render: ({ settings }) => <HabitsCard period={settings.period as "weekly" | "monthly"} />,
};

export default [HABITS_CARD] satisfies CardDef[];
