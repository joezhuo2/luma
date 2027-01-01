import { beforeEach, describe, expect, it, vi } from "vitest";
import { appUi } from "@/lib/app/appUi";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CardGrid } from "@/components/cards/CardGrid";
import { cardSettings } from "@/components/cards/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { arrange, cardLayouts, overlaps, type CardLayout } from "@/lib/cards/cardLayout";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { EMPTY_JOB, type Job } from "./model";

const state = vi.hoisted(() => ({ jobs: [] as object[], page: [] as string[], skillError: null as Error | null, wide: true }));
vi.mock("./useJobs", async (original) => ({ ...(await original<object>()), useJobs: () => ({ jobs: state.jobs, paths: [], folder: "Jobs", loading: false, error: null }), useJobMail: () => [] }));
vi.mock("./skill", async (original) => ({ ...(await original<object>()), useSkill: () => ({ files: null, loading: false, missing: !state.skillError, error: state.skillError, refresh: async () => undefined }) }));
vi.mock("./JobsPage", () => (state.page.push("JobsPage"), { default: () => null }));
vi.mock("./VoyageChat", () => (state.page.push("VoyageChat"), { VoyageChat: () => null }));

import { VOYAGE_CARDS } from "./cards";
import { NeedsCard } from "./JobCards";
import "./CallCards";
import { Debrief } from "./Debrief";
import { weekData } from "./weekChart";

const EMPTY: CardLayout = { cards: {}, hidden: [], settings: {} };
const today = toLocalDateStr();
const job = (company: string, more: Partial<Job> = {}): Job => ({ ...EMPTY_JOB, path: `Jobs/${company}.md`, company, role: "Dev", status: "applied", applied: today, ...more });
const card = (id: string) => VOYAGE_CARDS.find((c) => c.id === id)!;
const Wrap = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <TooltipProvider>{children}</TooltipProvider>
  </QueryClientProvider>
);
const show = (id: string, w: number, h: number, more = {}) => rtlRender(<Wrap>{card(id).render({ w, h, settings: { ...cardSettings(card(id).settings), ...more } })}</Wrap>);

beforeEach(() => {
  localStorage.clear();
  cardLayouts._reset();
  state.jobs = [];
  state.skillError = null;
  state.wide = true;
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: state.wide, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList);
});

describe("The Voyage's cards", () => {
  it("starts as the page was: chat, needs you, applications, full width, nothing over another", () => {
    const placed = arrange(EMPTY, VOYAGE_CARDS);
    expect(placed).toEqual({ chat: { x: 0, y: 0, w: 3, h: 2 }, needs: { x: 0, y: 2, w: 3, h: 1 }, applications: { x: 0, y: 3, w: 3, h: 3 } });
    const all = Object.values(arrange({ ...EMPTY, cards: Object.fromEntries(VOYAGE_CARDS.map((c) => [c.id, { x: 0, y: 0, ...c.defaultSize }])) }, VOYAGE_CARDS));
    expect(all).toHaveLength(VOYAGE_CARDS.length);
    expect(all.some((a, i) => all.slice(i + 1).some((b) => overlaps(a, b)))).toBe(false);
  });

  it("keeps the chat off the home screen and offers every other card", () => {
    expect(VOYAGE_CARDS.filter((c) => !c.pinnable).map((c) => c.id)).toEqual(["chat"]);
  });

  it("shows the number and the rows that fit when small, and every row when large", async () => {
    state.jobs = Array.from({ length: 7 }, (_, i) => job(`Firm ${i}`, { waiting_on: "me", next: `Task ${i}` }));
    const small = show("needs", 1, 1);
    expect(await screen.findByText("waiting on you")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("+4 more")).toBeInTheDocument();
    small.unmount();
    show("needs", 3, 2);
    expect(await screen.findAllByRole("listitem")).toHaveLength(7);
  });

  it("keeps every need and its button in one column", async () => {
    state.wide = false;
    state.jobs = Array.from({ length: 7 }, (_, i) => job(`Firm ${i}`, { waiting_on: "me", next: `Task ${i}` }));
    const done = vi.fn();
    rtlRender(
      <Wrap>
        <NeedsCard w={1} h={1} settings={cardSettings(card("needs").settings)} onOpen={() => undefined} onDone={done} />
      </Wrap>,
    );
    const buttons = await screen.findAllByRole("button", { name: /^(I replied|Done):/ });
    expect(buttons).toHaveLength(7);
    const limit = card("needs").settings!.find((f) => f.key === "items")!;
    expect(limit.when!({ w: 1, h: 1 })).toBe(false);
    state.wide = true;
    expect(limit.when!({ w: 1, h: 1 })).toBe(true);
    fireEvent.click(buttons[6]);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("says so when the job folder cannot be read", async () => {
    state.skillError = new Error("Disk error");
    state.jobs = [job("Fern")];
    const list = show("applications", 3, 2);
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk error");
    expect(screen.getByText("Fern")).toBeInTheDocument();
    list.unmount();
    show("weeks", 2, 1);
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk error");
    expect(screen.queryByText(/this week/)).toBeNull();
  });

  it("keeps two open copies of the same call notes the same", () => {
    const fern = job("Fern");
    const copy = <Debrief job={fern} onSave={async () => true} />;
    const page = (both: boolean) => (
      <Wrap>
        <div>{copy}</div>
        {both && <div>{copy}</div>}
      </Wrap>
    );
    const view = rtlRender(page(true));
    const [first, second] = screen.getAllByLabelText("How it went");
    fireEvent.change(second, { target: { value: "They said yes" } });
    expect(first).toHaveValue("They said yes");
    view.rerender(page(false));
    fireEvent.change(first, { target: { value: "They said yes!" } });
    view.rerender(page(true));
    expect(screen.getAllByLabelText("How it went")[1]).toHaveValue("They said yes!");
  });

  it("leaves follow-ups out when they are switched off", async () => {
    state.jobs = [job("Quiet", { waiting_on: "them", last_contact: addDays(today, -20) }), job("Owed", { waiting_on: "me" })];
    show("needs", 1, 1, { follow: false });
    expect(await screen.findByText("Owed", { exact: false })).toBeInTheDocument();
    expect(screen.queryByText("Quiet", { exact: false })).toBeNull();
  });

  it("names the next interview and the later ones", async () => {
    state.jobs = [job("Later", { call_at: `${addDays(today, 5)}T10:00` }), job("Soon", { call_at: `${addDays(today, 1)}T10:00`, contact: "Ann" }), job("Past", { call_at: `${addDays(today, -1)}T10:00` })];
    show("next", 1, 2);
    expect(await screen.findByText("Soon")).toBeInTheDocument();
    expect(screen.getByText(/tomorrow/)).toBeInTheDocument();
    expect(screen.getByText("With Ann")).toBeInTheDocument();
    expect(screen.getByText("Later")).toBeInTheDocument();
    expect(screen.queryByText("Past")).toBeNull();
  });

  it("counts applications by week, with quiet weeks as zero", () => {
    const data = weekData([{ day: "2026-12-30", value: 1 }, { day: "2026-12-28", value: 1 }, { day: "2026-12-15", value: 1 }, { day: "2026-01-01", value: 1 }], 3, "2026-12-31", "Applications");
    expect(data.keys).toEqual(["2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(data.series[0].values).toEqual([1, 0, 2]);
  });

  it("runs on the home screen without its page, and opens it", async () => {
    state.jobs = [job("Fern", { waiting_on: "me" })];
    const open = vi.fn();
    const pinned = ["needs", "applications", "weeks", "next", "prep", "debrief"].map((id) => ({ ...card(id), startHidden: false, onOpen: open }));
    rtlRender(
      <Wrap>
        <CardGrid page="home" cards={pinned} />
      </Wrap>,
    );
    fireEvent.click(await screen.findByText("You owe a reply"));
    expect(appUi.getState().openItem).toMatchObject({ kind: "job", id: (state.jobs[0] as { path: string }).path });
    appUi.setOpenItem(null);
    fireEvent.click((await screen.findAllByText("Fern")).map((el) => el.closest("button")).filter(Boolean).at(-1)!);
    expect(appUi.getState().openItem).toMatchObject({ kind: "job", id: (state.jobs[0] as { path: string }).path });
    appUi.setOpenItem(null);
    expect(open).not.toHaveBeenCalled();
    expect(await screen.findByRole("tab", { name: /Applied/ })).toHaveTextContent("Applied1");
    expect(await screen.findByText("No call is waiting for notes.")).toBeInTheDocument();
    expect(state.page).toEqual([]);
  });
});
