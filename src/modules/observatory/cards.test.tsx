import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CardContext, cardSettings } from "@/components/cards/card";
import { arrange, overlaps, readingOrder } from "@/lib/cards/cardLayout";
import { cardPins, readPins } from "@/lib/cards/cardPins";
import { appUi } from "@/lib/app/appUi";
import { toLocalDateStr } from "@/lib/utils";
import manifest from "./manifest";
import { topicDef } from "./cards";
import type { Course, Topic } from "./model";

vi.mock("./ObservatoryPage", () => {
  throw new Error("a pinned card loaded the page");
});
vi.mock("./useObservatory", async (original) => ({
  ...(await original<object>()),
  useCourses: () => ({
    courses: [{ path: "", course: { code: "MATH117", name: "Calculus", term: "2026F", color: "red", keywords: [], outcomes: [], exams: [{ name: "Final", date: toLocalDateStr(), done: false }], assessments: [], archived: false } as unknown as Course }],
    loading: false,
    error: null,
  }),
  useTopics: () => ({ topics: Array.from({ length: 12 }, (_, i) => ({ slug: `t${i}`, title: `Subtopic ${i + 1}`, body: "" }) as Topic), loading: false }),
  useTopicBodies: () => ({ topics: [], loading: false }),
  useProgress: () => ({ progress: {}, loading: false }),
}));

const onOpen = vi.fn();
const show = (code: string, w: number, h: number) => {
  const card = topicDef(code);
  return render(<CardContext.Provider value={{ label: code, title: code, onOpen }}>{card.render({ w, h, settings: cardSettings(card.settings) })}</CardContext.Provider>);
};

beforeEach(() => {
  localStorage.clear();
  cardPins._reset();
  onOpen.mockClear();
});

describe("The Observatory's topic cards", () => {
  it("start in order, three to a row, without an overlap", () => {
    const placed = arrange({ cards: {}, hidden: [], settings: {} }, ["A", "B", "C", "D"].map((c) => topicDef(c)));
    const rects = Object.values(placed);
    expect(readingOrder(placed)).toEqual(["topic:A", "topic:B", "topic:C", "topic:D"]);
    expect(rects.filter((r) => r.y === 0)).toHaveLength(3);
    expect(rects.some((a, i) => rects.some((b, j) => j > i && overlaps(a, b)))).toBe(false);
  });

  it("show more subtopics the larger they are", () => {
    const small = show("MATH117", 1, 1);
    expect(screen.getByText("Calculus")).toBeInTheDocument();
    expect(screen.getByText(/12 subtopics · Next exam today/)).toBeInTheDocument();
    const few = screen.getAllByText(/^Subtopic \d/).length;
    small.unmount();
    show("MATH117", 2, 2);
    expect(screen.getAllByText(/^Subtopic \d/).length).toBeGreaterThan(few);
    expect(screen.getByText("Final")).toBeInTheDocument();
  });

  it("come to the home screen from their pins, and open their topic", async () => {
    cardPins.add(readPins([{ page: "observatory", id: "topic:MATH117", label: "MATH117", size: { w: 1, h: 1 } }])[0]);
    expect((await manifest.cards()).default.map((c) => c.id)).toEqual(["topic:MATH117"]);
    show("MATH117", 1, 1);
    fireEvent.click(screen.getByRole("button", { name: "Open MATH117" }));
    expect(appUi.getState().observatoryTarget).toEqual({ code: "MATH117" });
    expect(onOpen).toHaveBeenCalled();
  });

  it("say so when the topic is gone", () => {
    show("GONE", 1, 1);
    expect(screen.getByText(/no longer in The Observatory/)).toBeInTheDocument();
  });
});
