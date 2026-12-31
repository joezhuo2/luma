import { suspendedCard } from "@/components/cards/suspendedCard";
import { orbitCards } from "./specs";

const lists = () => import("./ReviewLists");

export default orbitCards({
  "day-draft": suspendedCard(() => import("./DayDraftCard")),
  today: suspendedCard(() => import("./TodayCard")),
  habits: suspendedCard(() => import("./HabitsCard")),
  "mood-year": suspendedCard(() => import("./MoodYear")),
  tasks: suspendedCard(() => import("./TasksCard")),
  focus: suspendedCard(() => import("./FocusCard")),
  finished: suspendedCard(() => import("./FinishedCard")),
  money: suspendedCard(() => import("./MoneyCard")),
  trends: suspendedCard(() => lists().then((m) => ({ default: m.TrendsCard }))),
  insights: suspendedCard(() => lists().then((m) => ({ default: m.InsightsCard }))),
  mood: suspendedCard(() => import("./MoodCard")),
  sleep: suspendedCard(() => import("./SleepCard")),
  study: suspendedCard(() => import("./StudyCard")),
  notes: suspendedCard(() => lists().then((m) => ({ default: m.NotesCard }))),
  estimates: suspendedCard(() => lists().then((m) => ({ default: m.EstimatesCard }))),
  "habit-review": suspendedCard(() => lists().then((m) => ({ default: m.HabitReviewCard }))),
  agenda: suspendedCard(() => lists().then((m) => ({ default: m.AgendaCard }))),
  reflect: suspendedCard(() => import("./ReflectionCard")),
});
