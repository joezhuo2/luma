import { describe, expect, it } from "vitest";
import { buildFinished, finishedMarkdown, githubCovers } from "./finished";

const period = { start: "2026-12-21", end: "2026-12-27" };
const link = (repo: string, title: string) => ({ repo, title, url: `https://github.com/x/${repo}`, at: "2026-12-22T10:00:00Z" });

describe("buildFinished", () => {
  it("groups by kind, keeps the period's days and drops empty kinds", () => {
    const groups = buildFinished({
      period,
      github: { commits: [], releases: [link("luma", "v0.22.0")], merged: [link("nova", "Add tabs (#4)")], closed: [] },
      tasks: ["Laundry"],
      courses: [{ code: "ECE150", exams: [{ name: "Final", date: "2026-12-22", done: true }, { name: "Midterm", date: "2026-10-22", done: true }, { name: "Quiz", date: "2026-12-23" }] }],
      applications: [{ day: "2026-12-24", company: "Acme", role: "Intern", path: "Jobs/Acme.md" }, { day: "2026-12-01", company: "Old" }],
    });
    expect(groups.map((g) => [g.id, g.items.map((i) => i.title)])).toEqual([
      ["releases", ["luma v0.22.0"]],
      ["merged", ["nova: Add tabs (#4)"]],
      ["tasks", ["Laundry"]],
      ["exams", ["ECE150 Final"]],
      ["applications", ["Acme, Intern"]],
    ]);
    const note = finishedMarkdown(groups)!;
    expect(note).toContain("### Releases (1)\n\n- [luma v0.22.0](https://github.com/x/luma)");
    expect(note).toContain("- [[Jobs/Acme|Acme, Intern]]");
    expect(note).not.toContain("Laundry");
  });

  it("still lists the rest without GitHub, and nothing when there is nothing", () => {
    const base = { period, courses: [], applications: [] };
    expect(buildFinished({ ...base, tasks: ["A"] }).map((g) => g.id)).toEqual(["tasks"]);
    expect(finishedMarkdown(buildFinished({ ...base, tasks: [] }))).toBeNull();
  });
});

describe("githubCovers", () => {
  it("covers recent weeks and months only", () => {
    const today = "2026-12-26";
    expect(githubCovers(period, today)).toBe(true);
    expect(githubCovers({ start: "2026-10-01", end: "2026-10-31" }, today)).toBe(true);
    expect(githubCovers({ start: "2026-09-01", end: "2026-09-30" }, today)).toBe(false);
    expect(githubCovers({ start: "2026-01-01", end: "2026-12-31" }, today)).toBe(false);
    expect(githubCovers({ start: "2026-12-28", end: "2027-01-03" }, today)).toBe(false);
  });
});
