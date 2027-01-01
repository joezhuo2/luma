import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appUi } from "@/lib/app/appUi";
import type { DayRow } from "@/lib/calendar/dayTimeline";
import { TooltipProvider } from "@/components/ui/tooltip";

const row = (title: string, time: string, over: Partial<DayRow> = {}): DayRow => ({ key: title, section: "events", time, end: "", title, detail: "", ref: { kind: "event", id: title, title }, done: false, ...over });
const state = vi.hoisted(() => ({ rows: [] as unknown[], failed: [] as string[] }));
vi.mock("./useDay", () => ({ useDay: () => ({ rows: state.rows, loading: false, failed: state.failed }), useClock: () => "12:00" }));

import DayCard from "./DayCard";

const show = (w: number, h: number, settings = {}) =>
  render(
    <TooltipProvider>
      <DayCard w={w} h={h} settings={settings} />
    </TooltipProvider>,
  );

beforeEach(() => {
  state.rows = [row("Morning", "09:00"), row("Lunch", "12:30"), row("Evening", "19:00"), row("Read", "", { section: "habits", done: true, ref: null })];
  state.failed = [];
});
afterEach(() => {
  appUi.setOpenItem(null);
  appUi.setGoTo(null);
});

describe("the day card", () => {
  it("shows only the next thing in one cell", () => {
    show(1, 1);
    expect(screen.getByText("Lunch")).toBeInTheDocument();
    expect(screen.queryByText("Evening")).toBeNull();
    fireEvent.click(screen.getByText("Lunch"));
    expect(appUi.getState().openItem).toMatchObject({ kind: "event", id: "Lunch" });
  });

  it("shows the whole day when larger, with past items dimmed", () => {
    show(1, 2);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("Morning").closest("button")).toHaveClass("opacity-50");
    expect(screen.getByText("Lunch").closest("button")).toHaveAttribute("aria-current", "time");
    fireEvent.click(screen.getByText("Read"));
    expect(appUi.getState().goTo).toBe("orbit");
  });

  it("scrolls to the next item again when earlier rows arrive late", () => {
    const top = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return [...(this.parentElement?.children ?? [])].indexOf(this) * 32;
    });
    const all = state.rows;
    state.rows = all.slice(1);
    const card = <TooltipProvider><DayCard w={1} h={2} settings={{}} /></TooltipProvider>;
    const { rerender } = render(card);
    const box = screen.getByRole("list").parentElement!;
    expect(box.scrollTop).toBe(0);
    state.rows = all;
    rerender(<TooltipProvider><DayCard w={1} h={2} settings={{}} /></TooltipProvider>);
    expect(box.scrollTop).toBe(32);
    top.mockRestore();
  });

  it("can leave past items out", () => {
    show(2, 2, { past: false });
    expect(screen.queryByText("Morning")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("says when the day is over and when a section could not be read", () => {
    state.rows = [row("Morning", "09:00")];
    state.failed = ["posts"];
    show(1, 1);
    expect(screen.getByText("Nothing else today.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("posts due");
  });
});
