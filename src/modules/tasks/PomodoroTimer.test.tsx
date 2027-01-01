import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render as renderBare, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DEFAULT_WORK, pomodoro } from "@/lib/tasks/pomodoro";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: TooltipProvider });

vi.mock("@/contexts/AppContext", () => ({ useTasks: () => [] }));
vi.mock("@/modules/observatory/topicLinkIndex", async () => ({
  TopicNavigateContext: (await import("react")).createContext(null),
  useObservatoryLinksEnabled: () => false,
  useTopicLinkIndex: () => ({ topics: [], tasks: new Map(), events: new Map() }),
}));
vi.mock("./PomodoroTask", () => ({ default: () => null }));
vi.mock("./AmbientSound", () => ({ AmbientSoundSelect: () => null }));

const { default: PomodoroTimer } = await import("./PomodoroTimer");

afterEach(() => {
  vi.useRealTimers();
  pomodoro._reset();
});

it("leaves a paused time alone unless a new one is typed", () => {
  vi.useFakeTimers();
  render(<PomodoroTimer />);
  act(() => {
    pomodoro.start();
    vi.advanceTimersByTime(90_000);
    pomodoro.pause();
  });
  fireEvent.click(screen.getByText("23:30"));
  fireEvent.blur(screen.getByRole("textbox"));
  expect(pomodoro.getState()).toMatchObject({ remaining: DEFAULT_WORK - 90, workDuration: DEFAULT_WORK });

  fireEvent.click(screen.getByText("23:30"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "40" } });
  fireEvent.blur(screen.getByRole("textbox"));
  expect(pomodoro.getState()).toMatchObject({ remaining: 2400, workDuration: 2400 });
});
