import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CardGrid } from "@/components/cards/CardGrid";
import { cardSettings } from "@/components/cards/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { arrange, cardLayouts, overlaps, type CardLayout } from "@/lib/cardLayout";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { EMPTY_JOB, type Job } from "./model";

const state = vi.hoisted(() => ({ jobs: [] as object[], page: [] as string[] }));
vi.mock("./useJobs", async (original) => ({ ...(await original<object>()), useJobs: () => ({ jobs: state.jobs, paths: [], folder: "Jobs", loading: false, error: null }), useJobMail: () => [] }));
vi.mock("./skill", async (original) => ({ ...(await original<object>()), useSkill: () => ({ files: null, loading: false, missing: true, error: null, refresh: async () => undefined }) }));
vi.mock("./JobsPage", () => (state.page.push("JobsPage"), { default: () => null }));
vi.mock("./VoyageChat", () => (state.page.push("VoyageChat"), { VoyageChat: () => null }));

import { VOYAGE_CARDS } from "./cards";
import "./JobCards";
import "./CallCards";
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
    expect(open).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("tab", { name: /Applied/ })).toHaveTextContent("Applied1");
    expect(await screen.findByText("No call is waiting for notes.")).toBeInTheDocument();
    expect(state.page).toEqual([]);
  });
});
