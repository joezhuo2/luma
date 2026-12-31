import type { CardProps } from "@/components/cards/card";
import { lazyCard } from "@/components/cards/lazyCard";
import { orbitCards } from "./specs";

const lists = () => import("./ReviewLists");

export default orbitCards({
  "day-draft": lazyCard<CardProps>(() => import("./DayDraftCard")),
  today: lazyCard(() => import("./TodayCard")),
  habits: lazyCard(() => import("./HabitsCard")),
  "mood-year": lazyCard(() => import("./MoodYear")),
  tasks: lazyCard(() => import("./TasksCard")),
  focus: lazyCard(() => import("./FocusCard")),
  finished: lazyCard(() => import("./FinishedCard")),
  money: lazyCard(() => import("./MoneyCard")),
  trends: lazyCard(() => lists().then((m) => ({ default: m.TrendsCard }))),
  insights: lazyCard(() => lists().then((m) => ({ default: m.InsightsCard }))),
  mood: lazyCard(() => import("./MoodCard")),
  sleep: lazyCard(() => import("./SleepCard")),
  study: lazyCard(() => import("./StudyCard")),
  notes: lazyCard(() => lists().then((m) => ({ default: m.NotesCard }))),
  estimates: lazyCard(() => lists().then((m) => ({ default: m.EstimatesCard }))),
  "habit-review": lazyCard(() => lists().then((m) => ({ default: m.HabitReviewCard }))),
  agenda: lazyCard(() => lists().then((m) => ({ default: m.AgendaCard }))),
  reflect: lazyCard(() => import("./ReflectionCard")),
});
