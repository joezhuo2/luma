import { beforeEach, describe, expect, it } from "vitest";
import type { Habit } from "@/lib/orbit/habits";
import type { MailItem } from "@/lib/mail/mail";
import { AUTO_HABITS_KEY, applicationsIn, autoHabits, autoWhy, ruleMet, ticksDue, type AutoFacts, type AutoRule } from "./autoHabits";

const TODAY = "2026-12-26";
const YESTERDAY = "2026-12-25";
const habit: Habit = { id: "h1", name: "Apply", color: "red", position: 0, createdAt: "2026-12-01T12:00:00", archivedAt: null };
const mail = (over: Partial<MailItem>) => ({ id: "m", category: "job", jobStatus: "applied", company: "Acme", from: "Acme", receivedAt: `${TODAY}T10:00:00`, url: "https://mail/1", ...over }) as MailItem;
const committed: AutoFacts = { commits: [{ repo: "luna", count: 2, titles: [] }] };
const due = (rule: AutoRule, facts: AutoFacts, checks: { habitId: string; day: string }[] = []) => {
  autoHabits.setRule("h1", rule, YESTERDAY);
  return ticksDue(autoHabits.getState(), [habit], checks, [{ day: YESTERDAY, facts: {} }, { day: TODAY, facts }]);
};

beforeEach(() => {
  localStorage.clear();
  autoHabits._reset();
});

describe("ruleMet", () => {
  it("ticks an application from mail or a job note, on its own day", () => {
    const notes = [{ path: "Jobs/Globex.md", title: "Globex", frontmatter: { type: "job", company: "Globex", applied: TODAY } }];
    const facts = { applications: applicationsIn([mail({}), mail({ id: "n", jobStatus: "interview" })], notes, YESTERDAY, TODAY) };
    expect(ruleMet({ kind: "applied" }, TODAY, facts)).toBe("Applied to Acme and 1 more");
    expect(ruleMet({ kind: "applied" }, YESTERDAY, facts)).toBeNull();
    expect(ruleMet({ kind: "applied" }, TODAY, {})).toBeNull();
  });

  it("ticks a commit and enough focus, and nothing when the source is missing", () => {
    expect(ruleMet({ kind: "commit" }, TODAY, committed)).toBe("2 commits in luna");
    expect(ruleMet({ kind: "commit" }, TODAY, {})).toBeNull();
    expect(ruleMet({ kind: "focus", minutes: 30 }, TODAY, { focusMinutes: 29.9 })).toBeNull();
    expect(ruleMet({ kind: "focus", minutes: 30 }, TODAY, { focusMinutes: 30 })).toBe("30 min of focus");
    expect(ruleMet({ kind: "wake", time: "06:00", grace: 30 }, TODAY, {})).toBeNull();
  });
});

describe("applicationsIn", () => {
  it("counts a company once a day when its mail and its note agree", () => {
    const notes = [
      { path: "Jobs/Acme.md", title: "Acme", frontmatter: { type: "job", company: "acme", role: "Kernel engineer", applied: TODAY } },
      { path: "Jobs/None.md", title: "None", frontmatter: { type: "job", applied: "" } },
      { path: "a.md", title: "a", frontmatter: { applied: TODAY } },
    ];
    expect(applicationsIn([mail({}), mail({ id: "2" })], notes, TODAY, TODAY).map((a) => [a.company, a.role])).toEqual([["acme", "Kernel engineer"]]);
  });
});

describe("ticksDue", () => {
  it("ticks today and yesterday, but no day before the rule was picked", () => {
    autoHabits.setRule("h1", { kind: "commit" }, TODAY);
    const days = [{ day: YESTERDAY, facts: committed }, { day: TODAY, facts: committed }];
    expect(ticksDue(autoHabits.getState(), [habit], [], days).map((t) => t.day)).toEqual([TODAY]);
    autoHabits.setRule("h1", null);
    autoHabits.setRule("h1", { kind: "commit" }, YESTERDAY);
    expect(ticksDue(autoHabits.getState(), [habit], [], days).map((t) => t.day)).toEqual([YESTERDAY, TODAY]);
  });

  it("leaves a day that is ticked or partly logged alone", () => {
    expect(due({ kind: "commit" }, committed)).toHaveLength(1);
    expect(due({ kind: "commit" }, committed, [{ habitId: "h1", day: TODAY }])).toEqual([]);
  });

  it("never ticks again what the user unticked, also after a restart", () => {
    autoHabits.decide("h1", TODAY, "2 commits in luna");
    expect(autoWhy(autoHabits.getState().decided, "h1", TODAY)).toBe("2 commits in luna");
    autoHabits.decide("h1", TODAY);
    expect(autoWhy(autoHabits.getState().decided, "h1", TODAY)).toBeUndefined();
    autoHabits._reset();
    expect(due({ kind: "commit" }, committed)).toEqual([]);
  });

  it("may try again after a write that failed", () => {
    const undo = autoHabits.decide("h1", TODAY, "why");
    expect(due({ kind: "commit" }, committed)).toEqual([]);
    undo();
    expect(due({ kind: "commit" }, committed)).toHaveLength(1);
  });

  it("skips habits that are archived or have no rule", () => {
    autoHabits.setRule("h1", { kind: "commit" }, YESTERDAY);
    const days = [{ day: TODAY, facts: committed }];
    expect(ticksDue(autoHabits.getState(), [{ ...habit, archivedAt: `${YESTERDAY}T12:00:00` }, { ...habit, id: "h2" }], [], days)).toEqual([]);
  });
});

describe("autoHabits store", () => {
  it("keeps rules on the device and drops broken ones", () => {
    autoHabits.setRule("h1", { kind: "wake", time: "06:00", grace: 999 }, TODAY);
    autoHabits._reset();
    expect(autoHabits.getState().rules.h1).toEqual({ kind: "wake", time: "06:00", grace: 180, since: TODAY });
    localStorage.setItem(AUTO_HABITS_KEY, '{"a":{"kind":"wake","time":"6"},"b":{"kind":"x"},"c":null}');
    autoHabits._reset();
    expect(autoHabits.getState().rules).toEqual({});
  });
});
