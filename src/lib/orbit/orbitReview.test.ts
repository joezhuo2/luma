import { describe, expect, it } from "vitest";
import {
  buildAgenda,
  buildReview,
  estimateAccuracy,
  exportPath,
  formatEstimateDiff,
  focusByTask,
  inProgressPeriod,
  isoWeek,
  latestReadyPeriod,
  periodContaining,
  periodLabel,
  periodStats,
  readyTitle,
  reviewsToAnnounce,
  shiftPeriod,
  toMarkdown,
  weekOfPeriod,
  type ReviewData,
} from "./orbitReview";

const local = (day: string, time = "12:00") => new Date(`${day}T${time}:00`);
const iso = (day: string, time = "12:00") => local(day, time).toISOString();

const empty: ReviewData = { completions: [], focus: [], tasks: [], transactions: [], notes: [], events: [] };

describe("review periods", () => {
  it("runs weeks Monday to Sunday", () => {
    // 2026-10-03 is a Saturday.
    expect(periodContaining("weekly", "2026-10-03")).toMatchObject({ start: "2026-09-28", end: "2026-10-04", key: "2026-W40" });
    expect(periodContaining("weekly", "2026-10-04").start).toBe("2026-09-28");
    expect(periodContaining("weekly", "2026-10-05").start).toBe("2026-10-05");
  });

  it("makes the week's review ready at 18:00 on Sunday", () => {
    expect(latestReadyPeriod("weekly", local("2026-10-04", "17:59")).start).toBe("2026-09-21");
    expect(latestReadyPeriod("weekly", local("2026-10-04", "18:00")).start).toBe("2026-09-28");
    expect(latestReadyPeriod("weekly", local("2026-10-07", "09:00")).start).toBe("2026-09-28");
  });

  it("makes the month's review ready at 18:00 on its last day", () => {
    expect(latestReadyPeriod("monthly", local("2026-10-31", "17:59")).key).toBe("2026-09");
    expect(latestReadyPeriod("monthly", local("2026-10-31", "18:00")).key).toBe("2026-10");
    expect(latestReadyPeriod("monthly", local("2026-02-28", "18:30"))).toMatchObject({ start: "2026-02-01", end: "2026-02-28" });
  });

  it("offers the period still in progress until its review is ready", () => {
    // Saturday: last week's review is the latest ready one, this week is still running.
    expect(inProgressPeriod("weekly", local("2026-10-03"))).toMatchObject({ start: "2026-09-28", end: "2026-10-04" });
    expect(inProgressPeriod("monthly", local("2026-10-03"))?.key).toBe("2026-10");
    // From 18:00 on the last day the current period is the ready review itself.
    expect(inProgressPeriod("weekly", local("2026-10-04", "18:00"))).toBeNull();
    expect(inProgressPeriod("monthly", local("2026-10-31", "18:00"))).toBeNull();
  });

  it("steps across month and year ends", () => {
    const jan = periodContaining("monthly", "2027-01-15");
    expect(shiftPeriod(jan, -1)).toMatchObject({ key: "2026-12", end: "2026-12-31" });
    expect(shiftPeriod(jan, 1)).toMatchObject({ key: "2027-02", end: "2027-02-28" });
    const week = periodContaining("weekly", "2026-12-30");
    expect(shiftPeriod(week, 1).start).toBe("2027-01-04");
  });

  it("numbers ISO weeks by their Thursday", () => {
    expect(isoWeek("2026-12-31")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2027-01-03")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2027-01-04")).toEqual({ year: 2027, week: 1 });
  });

  it("labels and names periods", () => {
    const week = periodContaining("weekly", "2026-10-01");
    expect(periodLabel(week)).toBe("Sep 28 – Oct 4, 2026");
    expect(exportPath(week)).toBe("Reviews/Weekly/2026-W40.md");
    const month = periodContaining("monthly", "2026-10-01");
    expect(periodLabel(month)).toBe("October 2026");
    expect(exportPath(month)).toBe("Reviews/Monthly/2026-10.md");
  });

  it("counts weeks of a month from its first Monday-started week", () => {
    const oct = periodContaining("monthly", "2026-10-15");
    expect(weekOfPeriod(oct, "2026-10-01")).toBe(1);
    expect(weekOfPeriod(oct, "2026-10-05")).toBe(2);
    expect(weekOfPeriod(oct, "2026-10-31")).toBe(5);
  });
});

describe("period stats", () => {
  const week = periodContaining("weekly", "2026-10-01");

  it("counts only what falls inside the period", () => {
    const data: ReviewData = {
      ...empty,
      completions: [
        { title: "A", completedAt: iso("2026-09-28", "00:30") },
        { title: "B", completedAt: iso("2026-10-04", "23:30") },
        { title: "C", completedAt: iso("2026-10-05", "00:10") },
      ],
      focus: [
        { endedAt: iso("2026-09-30"), seconds: 1500 },
        { endedAt: iso("2026-10-02"), seconds: 1530 },
        { endedAt: iso("2026-10-06"), seconds: 1500 },
      ],
      tasks: [
        { name: "New", startDate: "2026-10-01", endDate: "2026-10-01", completed: false, createdAt: iso("2026-10-01") },
        { name: "Old", startDate: "2026-09-01", endDate: "2026-09-01", completed: false, createdAt: iso("2026-09-01") },
      ],
      transactions: [
        { amount: 1000, type: "income", date: "2026-10-01" },
        { amount: 25.5, type: "expense", date: "2026-10-02" },
        { amount: 10.25, type: "expense", date: "2026-10-04" },
        { amount: 99, type: "expense", date: "2026-10-05" },
      ],
      notes: [
        { title: "n1", path: "n1.md", created: "2026-09-29" },
        { title: "n2", path: "n2.md", created: "2026-09-27" },
        { title: "n3", path: "n3.md", created: null },
      ],
    };
    expect(periodStats(week, data)).toEqual({ done: 2, added: 1, focusMinutes: 51, income: 1000, expenses: 35.75, notes: 1, habitRate: 0 });
  });

  it("compares with last period and the four-week average", () => {
    const data: ReviewData = {
      ...empty,
      completions: [
        // This week: 3. Last week: 1. Two and three weeks back: 2 each. Four back: 3.
        ...["2026-09-29", "2026-09-30", "2026-10-01"].map((d) => ({ title: d, completedAt: iso(d) })),
        { title: "w-1", completedAt: iso("2026-09-22") },
        { title: "w-2a", completedAt: iso("2026-09-15") },
        { title: "w-2b", completedAt: iso("2026-09-16") },
        { title: "w-3a", completedAt: iso("2026-09-08") },
        { title: "w-3b", completedAt: iso("2026-09-09") },
        ...["2026-08-31", "2026-09-01", "2026-09-02"].map((d) => ({ title: d, completedAt: iso(d) })),
      ],
    };
    const review = buildReview(week, data);
    const done = review.trends.find((t) => t.id === "done");
    expect(done).toMatchObject({ value: 3, previous: 1, average: 2 });
    expect(review.completedTitles).toEqual(["2026-09-29", "2026-09-30", "2026-10-01"]);
  });

  it("totals focus per day", () => {
    const review = buildReview(week, { ...empty, focus: [{ endedAt: iso("2026-10-01"), seconds: 3000 }, { endedAt: iso("2026-10-01", "20:00"), seconds: 600 }] });
    expect(review.focusByDay).toHaveLength(7);
    expect(review.focusByDay.find((d) => d.day === "2026-10-01")?.minutes).toBe(60);
    expect(review.focusPerDay).toBe(9);
  });

  it("counts habits done per day up to today", () => {
    const h = { id: "h1", name: "h1", color: "red", position: 0, createdAt: iso("2026-09-01"), archivedAt: null } as never;
    const review = buildReview(week, {
      ...empty,
      today: "2026-10-01",
      habits: [h],
      habitChecks: [{ habitId: "h1", day: "2026-10-01" }],
    });
    expect(review.habitsByDay.at(-1)).toEqual({ day: "2026-10-01", done: 1 });
    expect(review.habitsByDay.find((d) => d.day === "2026-09-30")?.done).toBe(0);
    expect(review.habitsByDay.some((d) => d.day > "2026-10-01")).toBe(false);
  });
});

describe("focus by task", () => {
  const week = periodContaining("weekly", "2026-10-01");
  const run = (seconds: number, taskId: string | null, taskTitle: string | null, day = "2026-10-01") => ({
    endedAt: iso(day),
    seconds,
    taskId,
    taskTitle,
  });

  it("groups the period's focus by task, largest first, with No task last", () => {
    const slices = focusByTask(week, [
      run(600, "a", "Write report"),
      run(1200, "b", "Review PR"),
      run(1200, "a", "Write report"),
      run(900, null, null),
      run(6000, "a", "Write report", "2026-09-20"),
    ]);
    expect(slices.map((s) => [s.kind, s.label, s.minutes, s.sessions])).toEqual([
      ["task", "Write report", 30, 2],
      ["task", "Review PR", 20, 1],
      ["none", "No task", 15, 1],
    ]);
    expect(slices.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1);
    expect(slices[0].share).toBeCloseTo(1800 / 3900);
  });

  it("labels a renamed task with its latest title", () => {
    const slices = focusByTask(week, [run(600, "a", "Old name", "2026-09-29"), run(600, "a", "New name", "2026-10-02")]);
    expect(slices[0].label).toBe("New name");
  });

  it("keeps a deleted task's runs together by title", () => {
    const slices = focusByTask(week, [run(600, null, "Gone task"), run(600, null, "Gone task")]);
    expect(slices).toHaveLength(1);
    expect(slices[0]).toMatchObject({ kind: "task", label: "Gone task", sessions: 2 });
  });

  it("names a run saved without a title from the task list", () => {
    const slices = focusByTask(week, [run(600, "a", null)], [{ id: "a", name: "From list" }]);
    expect(slices[0].label).toBe("From list");
    expect(focusByTask(week, [run(600, "z", null)])[0].label).toBe("Untitled task");
  });

  it("folds tasks past the seventh into Other, listing them", () => {
    const records = Array.from({ length: 10 }, (_, i) => run((20 - i) * 60, `t${i}`, `Task ${i}`));
    const slices = focusByTask(week, records);
    expect(slices).toHaveLength(8);
    const other = slices[7];
    expect(other).toMatchObject({ kind: "other", label: "Other", minutes: 11 + 12 + 13, sessions: 3 });
    expect(other.members?.map((m) => m.label)).toEqual(["Task 7", "Task 8", "Task 9"]);
  });

  it("shows an eighth task on its own rather than an Other of one", () => {
    const records = Array.from({ length: 8 }, (_, i) => run((20 - i) * 60, `t${i}`, `Task ${i}`));
    expect(focusByTask(week, records).map((s) => s.kind)).not.toContain("other");
  });

  it("is empty with no focus", () => {
    expect(focusByTask(week, [])).toEqual([]);
  });

  it("is part of the review and its export", () => {
    const review = buildReview(week, { ...empty, focus: [run(1800, "a", "Write report"), run(600, null, null)] });
    expect(review.focusByTask.map((s) => s.label)).toEqual(["Write report", "No task"]);
    const md = toMarkdown(review);
    expect(md).toContain("### By task");
    expect(md).toContain("- Write report: 30 min (75%)");
    expect(md).toContain("- No task: 10 min (25%)");
  });
});

describe("budgets", () => {
  const month = periodContaining("monthly", "2026-10-01");

  it("export a Budgets table only when budgets are given", () => {
    expect(toMarkdown(buildReview(month, empty))).not.toContain("### Budgets");
    const md = toMarkdown(buildReview(month, { ...empty, budgets: [{ name: "Dining", budget: 200, spent: 250 }] }));
    expect(md).toContain("### Budgets");
    expect(md).toContain("| Dining | $250.00 | $200.00 | 125% |");
  });
});

describe("estimates vs actual", () => {
  const week = periodContaining("weekly", "2026-10-01");
  const categories = [
    { id: "work", name: "Work", color: "hsl(0 0% 50%)" },
    { id: "home", name: "Home" },
  ];
  const task = (id: string, estimateMinutes: number | undefined, categoryId = "work") => ({
    id,
    name: id,
    startDate: "2026-10-01",
    endDate: "2026-10-01",
    completed: true,
    categoryId,
    estimateMinutes,
  });
  const run = (taskId: string, minutes: number, day = "2026-10-01", time = "10:00") => ({
    endedAt: iso(day, time),
    seconds: minutes * 60,
    taskId,
  });
  const done = (taskId: string, day = "2026-10-01", time = "12:00", categoryId: string | null = null) => ({
    title: taskId,
    completedAt: iso(day, time),
    taskId,
    categoryId,
  });

  it("averages each category's over- and under-runs", () => {
    const rows = estimateAccuracy(week, {
      tasks: [task("a", 60), task("b", 30), task("c", 60, "home")],
      completions: [done("a"), done("b"), done("c")],
      focus: [run("a", 50), run("a", 40), run("b", 15), run("c", 30)],
      categories,
    });
    expect(rows).toEqual([
      { key: "work", label: "Work", color: "hsl(0 0% 50%)", tasks: 2, estimateMinutes: 90, actualMinutes: 105, avgDiffMinutes: 8, avgDiffPercent: 0 },
      { key: "home", label: "Home", color: undefined, tasks: 1, estimateMinutes: 60, actualMinutes: 30, avgDiffMinutes: -30, avgDiffPercent: -50 },
    ]);
  });

  it("leaves out tasks without an estimate or focus, and other periods", () => {
    const rows = estimateAccuracy(week, {
      tasks: [task("a", undefined), task("b", 30), task("c", 30)],
      completions: [done("a"), done("b"), done("c", "2026-09-20")],
      focus: [run("a", 20), run("c", 20, "2026-09-20", "10:00")],
      categories,
    });
    expect(rows).toEqual([]);
  });

  it("counts a repeating task's focus only since its previous completion, and uses the category it was completed in", () => {
    const rows = estimateAccuracy(week, {
      tasks: [task("r", 30, "home")],
      completions: [done("r", "2026-09-30", "12:00", "work"), done("r", "2026-10-01", "12:00", "work")],
      focus: [run("r", 30, "2026-09-30", "11:00"), run("r", 45, "2026-10-01", "11:00"), run("r", 5, "2026-10-01", "12:03")],
      categories,
    });
    expect(rows.map((r) => [r.label, r.tasks, r.actualMinutes, r.avgDiffMinutes])).toEqual([
      ["Work", 2, 80, 10],
    ]);
  });

  it("formats the average and lands in the exported note", () => {
    expect(formatEstimateDiff({ avgDiffMinutes: 75, avgDiffPercent: 25 })).toBe("+1 h 15 min (+25%)");
    expect(formatEstimateDiff({ avgDiffMinutes: -5, avgDiffPercent: -10 })).toBe("−5 min (−10%)");
    expect(formatEstimateDiff({ avgDiffMinutes: 0, avgDiffPercent: 0 })).toBe("on target");
    const review = buildReview(week, {
      ...empty,
      tasks: [task("a", 60)],
      completions: [done("a")],
      focus: [run("a", 90)],
      categories,
    });
    expect(toMarkdown(review)).toContain("| Work | 1 | 1 h | 1 h 30 min | +30 min (+50%) |");
  });
});

describe("agenda", () => {
  const next = periodContaining("weekly", "2026-10-07");

  it("lists events and each open task once, in order", () => {
    const agenda = buildAgenda(next, {
      events: [
        { id: "e1", calendarId: "c", summary: "Dentist", startDate: "2026-10-06", startTime: "09:30", allDay: false },
        { summary: "Holiday", startDate: "2026-10-11", startTime: "", allDay: true },
        { summary: "Later", startDate: "2026-10-20", startTime: "", allDay: true },
      ],
      tasks: [
        { name: "Daily", startDate: "2026-09-01", endDate: "2026-09-01", completed: false, repeat: { kind: "days", every: 1 } },
        { id: "t1", name: "Report", startDate: "2026-10-08", endDate: "2026-10-09", startTime: "14:00", completed: false },
        { name: "Done", startDate: "2026-10-08", endDate: "2026-10-08", completed: true },
      ],
    });
    expect(agenda.map((a) => a.title)).toEqual(["Daily", "Dentist", "Report", "Holiday"]);
    expect(agenda[0]).toMatchObject({ day: "2026-10-05", repeats: true, kind: "task" });
    expect(agenda[2]).toMatchObject({ time: "14:00", ref: { kind: "task", id: "t1" } });
    expect(agenda[1].ref).toEqual({ kind: "event", id: "e1", title: "Dentist", meta: { calendarId: "c", date: "2026-10-06" } });
    expect(agenda[0].ref).toBeUndefined();
  });
});

describe("markdown export", () => {
  const week = periodContaining("weekly", "2026-10-01");
  const review = buildReview(week, {
    ...empty,
    completions: [{ title: "Ship v0.8.0", completedAt: iso("2026-10-01") }],
    transactions: [{ amount: 12, type: "expense", date: "2026-10-01" }],
    notes: [{ title: "Orbit ideas", path: "Ideas/Orbit.md", created: "2026-10-02" }],
  });

  it("puts the numbers in frontmatter and lists the names", () => {
    const md = toMarkdown(review, undefined, local("2026-10-04", "18:00"));
    expect(md).toMatch(/^---\ntype: weekly-review\nperiod: 2026-W40\n/);
    expect(md).toContain("tasks_completed: 1");
    expect(md).toContain("expenses: 12");
    expect(md).toContain("- Ship v0.8.0");
    expect(md).toContain("[[Ideas/Orbit|Orbit ideas]]");
    expect(md).not.toContain("## Reflection");
  });

  it("adds the chosen prompt and note, either one optional", () => {
    expect(toMarkdown(review, { prompt: "Focus for next", note: "Less email." })).toContain(
      "## Reflection\n\n### Focus for next week\n\nLess email.\n",
    );
    expect(toMarkdown(review, { prompt: null, note: "Just a note" })).toContain("## Reflection\n\nJust a note\n");
    expect(toMarkdown(review, { prompt: "What went well", note: "  " })).toContain("### What went well");
  });
});

describe("yearly review", () => {
  it("runs calendar years, ready at 18:00 on December 31", () => {
    expect(periodContaining("yearly", "2026-10-08")).toMatchObject({ start: "2026-01-01", end: "2026-12-31", key: "2026" });
    expect(latestReadyPeriod("yearly", local("2026-12-31", "17:59")).key).toBe("2025");
    expect(latestReadyPeriod("yearly", local("2026-12-31", "18:00")).key).toBe("2026");
    expect(inProgressPeriod("yearly", local("2026-10-08"))?.key).toBe("2026");
    expect(inProgressPeriod("yearly", local("2026-12-31", "18:00"))).toBeNull();
    expect(shiftPeriod(periodContaining("yearly", "2026-06-01"), -2)).toMatchObject({ key: "2024", start: "2024-01-01" });
  });

  it("labels and names years", () => {
    const year = periodContaining("yearly", "2026-03-01");
    expect(periodLabel(year)).toBe("2026");
    expect(exportPath(year)).toBe("Reviews/Yearly/2026.md");
  });

  it("totals focus by month and exports it", () => {
    const year = periodContaining("yearly", "2026-03-01");
    const review = buildReview(year, {
      ...empty,
      focus: [
        { endedAt: iso("2026-01-10"), seconds: 3600 },
        { endedAt: iso("2026-01-20"), seconds: 1800 },
        { endedAt: iso("2026-12-31"), seconds: 600 },
        { endedAt: iso("2025-12-31"), seconds: 6000 },
      ],
    });
    expect(review.focusByMonth).toHaveLength(12);
    expect(review.focusByMonth[0]).toEqual({ month: "2026-01", minutes: 90 });
    expect(review.focusByMonth[11]).toEqual({ month: "2026-12", minutes: 10 });
    expect(review.focusPerMonth).toBe(8);
    expect(review.previous.focusMinutes).toBe(100);
    expect(review.next.key).toBe("2027");

    const md = toMarkdown(review, { prompt: "Focus for next" });
    expect(md).toMatch(/^---\ntype: yearly-review\nperiod: 2026\n/);
    expect(md).toContain("# Yearly review · 2026");
    expect(md).toContain("- January: 1 h 30 min");
    expect(md).toContain("## Next year");
    expect(md).toContain("### Focus for next year");
    expect(md).toContain("vs 2-year average");
  });
});

describe("ready announcements", () => {
  const kinds = (now: Date, seen = {}, notified = {}) => reviewsToAnnounce(now, seen, notified).map((p) => p.kind);
  const sunday = local("2026-10-11", "18:00");
  const seenOlder = { monthly: "2026-09", yearly: "2025" };

  it("announces the newest ready review of each kind not yet seen or announced", () => {
    expect(kinds(local("2026-10-11", "17:59"), { ...seenOlder, weekly: "2026-W40" })).toEqual([]);
    expect(reviewsToAnnounce(sunday, seenOlder, {})).toMatchObject([{ kind: "weekly", key: "2026-W41" }]);
    expect(kinds(sunday, seenOlder, { weekly: "2026-W41" })).toEqual([]);
    expect(kinds(sunday, { ...seenOlder, weekly: "2026-W41" })).toEqual([]);
  });

  it("still announces on a later launch, and moves on to the next period", () => {
    expect(kinds(local("2026-10-14", "09:00"), seenOlder, { weekly: "2026-W40" })).toEqual(["weekly"]);
    expect(kinds(local("2026-10-18", "18:00"), seenOlder, { weekly: "2026-W41" })).toEqual(["weekly"]);
  });

  it("gathers reviews that turn ready together", () => {
    // December 31, 2028 is a Sunday: the week, the month and the year end together.
    expect(kinds(local("2028-12-31", "18:00"), { weekly: "2028-W51", monthly: "2028-11", yearly: "2027" })).toEqual([
      "weekly",
      "monthly",
      "yearly",
    ]);
  });

  it("words one or several ready reviews", () => {
    expect(readyTitle(["weekly"])).toBe("Weekly review ready");
    expect(readyTitle(["weekly", "monthly"])).toBe("Weekly and monthly reviews ready");
    expect(readyTitle(["weekly", "monthly", "yearly"])).toBe("Weekly, monthly and yearly reviews ready");
  });

});
