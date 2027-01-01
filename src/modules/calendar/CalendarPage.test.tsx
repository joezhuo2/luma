import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { appUi } from "@/lib/app/appUi";
import { sendTo } from "@/lib/items/sendTo";

const add = vi.hoisted(() => vi.fn());
const create = vi.hoisted(() => vi.fn());
const data = vi.hoisted(() => ({ tasks: [], connected: true }));
vi.mock("@/hooks/useItemLinks", () => ({ useLinkActions: () => ({ add, remove: vi.fn() }), useRelated: () => ({ links: [], loading: false, failed: false, retry: vi.fn() }) }));
vi.mock("@/contexts/AppContext", () => ({ useTasks: () => data.tasks, useTaskCategories: () => [], useAppActions: () => ({}) }));
vi.mock("@/modules/observatory/TopicLinkControl", () => ({ TopicChips: () => null, TopicLinkControl: () => null }));
vi.mock("@/hooks/useMail", () => ({ useMailStatus: () => ({ data: undefined }), useMailDigest: () => ({ data: undefined }) }));
vi.mock("@/components/day/DayCard", () => ({ default: () => <p>The day</p> }));
vi.mock("@/hooks/useGoogleCalendar", async (original) => {
  const idle = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, error: null };
  return {
    ...(await original<typeof import("@/hooks/useGoogleCalendar")>()),
    useCalendarStatus: () => ({ data: { connected: data.connected, configured: true }, isPending: false, isError: false }),
    useCalendarList: () => ({ data: { calendars: [{ id: "primary", summary: "Mine" }] } }),
    useCalendarEvents: () => ({ data: { events: [] }, isPending: false, isError: false, isFetching: false }),
    usePrefetchCalendarEvents: () => {},
    useCreateEvent: () => ({ ...idle, mutate: create }),
    useUpdateEvent: () => idle,
    useConnectCalendar: () => idle,
    useDisconnectCalendar: () => idle,
  };
});

import CalendarPage from "./CalendarPage";

const Wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <TooltipProvider>{children}</TooltipProvider>
  </QueryClientProvider>
);

Element.prototype.scrollIntoView = () => {};

const job = { kind: "job" as const, id: "Jobs/fern.md", title: "Fern, Developer", info: { date: "2099-01-05", time: "14:00" } };

beforeEach(() => {
  vi.clearAllMocks();
  data.connected = true;
  appUi.setDraft(null);
  render(<CalendarPage />, { wrapper: Wrap });
});

describe("an event made from an item", () => {
  it("opens filled in, and links the event once Google saved it", async () => {
    act(() => sendTo("event", job));
    expect(await screen.findByPlaceholderText("Event title...")).toHaveValue("Fern, Developer");
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add Event" }));
    expect(create.mock.calls[0][0].input).toMatchObject({ startDate: "2099-01-05", startTime: "14:00", endTime: "15:00" });
    expect(add).not.toHaveBeenCalled();
    act(() => create.mock.calls[0][1].onSuccess({ event: { id: "e9", calendarId: "primary", startDate: "2099-01-05" } }));
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ kind: "event", id: "e9" }), expect.objectContaining({ kind: "job", id: "Jobs/fern.md" }));
  });

  it("links the first day of a repeating event", async () => {
    act(() => sendTo("event", job));
    await screen.findByPlaceholderText("Event title...");
    fireEvent.click(screen.getByRole("combobox", { name: /repeat/i }));
    fireEvent.click(await screen.findByRole("option", { name: /week/i }));
    fireEvent.click(screen.getByRole("button", { name: "Add Event" }));
    act(() => create.mock.calls[0][1].onSuccess({ event: { id: "e9", calendarId: "primary", startDate: "2099-01-05", startISO: "2099-01-05T14:00:00-05:00", allDay: false, recurringEventId: null } }));
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ id: "e9_20990105T190000Z" }), expect.anything());
  });

  it("leaves nothing when closed, and the next new event is empty", async () => {
    act(() => sendTo("event", job));
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(appUi.getState().draft).toBeNull();
    await waitFor(() => expect(screen.queryByPlaceholderText("Event title...")).toBeNull());
    fireEvent.click(screen.getAllByRole("button", { name: "New Event" })[0]);
    expect(await screen.findByPlaceholderText("Event title...")).toHaveValue("");
    expect(add).not.toHaveBeenCalled();
  });

  it("keeps the day card hidden until it is asked for", () => {
    expect(screen.queryByText("The day")).toBeNull();
  });
});
