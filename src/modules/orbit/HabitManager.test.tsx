import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const addHabit = vi.fn();
vi.mock("@/hooks/useHabits", () => ({
  useHabitsData: () => ({ data: { habits: [], completions: [] } }),
  useHabitActions: () => ({ addHabit, archiveHabit: vi.fn(), reorderHabits: vi.fn(), updateHabit: vi.fn() }),
}));

const { HabitManager } = await import("./HabitManager");

it("clears the new habit's name only once it is saved", async () => {
  addHabit.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<HabitManager open onOpenChange={() => {}} />);
  const name = screen.getByLabelText("New habit name");
  const add = screen.getByRole("button", { name: "Add habit" });
  fireEvent.change(name, { target: { value: "Read" } });
  fireEvent.click(add);
  await waitFor(() => expect(add).toBeEnabled());
  expect(name).toHaveValue("Read");
  fireEvent.click(add);
  await waitFor(() => expect(name).toHaveValue(""));
});
