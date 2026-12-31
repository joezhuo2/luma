import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({ loading: true, tasks: [] as object[] }));
vi.mock("@/contexts/AppContext", () => ({ useAppLoading: () => data.loading, useTasks: () => data.tasks }));
vi.mock("@/hooks/useGoogleCalendar", () => ({
  calendarWasConnected: () => false,
  useCalendarStatus: () => ({ isLoading: false }),
  useCalendarEvents: () => ({ isLoading: false }),
}));
vi.mock("@/hooks/useHabits", () => ({ useHabitsData: () => ({ isLoading: false }) }));
vi.mock("@/hooks/useTodayCapacity", () => ({ pickedCalendarId: () => "primary" }));
vi.mock("@/modules/observatory/useStudySummary", () => ({ useStudySummary: () => ({ loading: false, due: 0 }) }));

import NowCard from "./NowCard";
import { NowSkeleton } from "@/components/ui/dashboard-skeletons";

const card = () => <NowCard installed={() => true} />;
const late = { id: "1", title: "Send the form", completed: false, dueDate: "2020-01-01", priority: "high" };

beforeEach(() => {
  localStorage.clear();
  Object.assign(data, { loading: true, tasks: [] });
});

it("keeps no place for the bar when it had nothing to show last time", () => {
  expect(render(<NowSkeleton />).container.innerHTML).toBe("");
  expect(render(card()).container.innerHTML).toBe("");
});

it("keeps the place until the data is in when it was shown last time", () => {
  Object.assign(data, { loading: false, tasks: [late] });
  const first = render(card());
  expect(screen.getByRole("button", { name: /^Now:/ })).toBeTruthy();
  first.unmount();

  Object.assign(data, { loading: true, tasks: [] });
  const again = render(card());
  expect(again.container.querySelector("[aria-hidden]")).toBeTruthy();
  data.loading = false;
  again.rerender(<NowCard installed={() => true} onNavigate={() => undefined} />);
  expect(again.container.innerHTML).toBe("");
  expect(render(<NowSkeleton />).container.innerHTML).toBe("");
});
