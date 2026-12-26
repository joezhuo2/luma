import { describe, expect, it } from "vitest";
import { splitNote } from "@/lib/frontmatter";
import { changedFields, editJob, EMPTY_JOB, groupJobs, jobFrom, jobNote, jobSlug, needOf, needs, toStatus, type Job } from "./model";
import { demote, plain, section, setSection, timeOf } from "./noteBody";

const NOW = new Date(2026, 11, 26, 14, 5);
const job = (over: Partial<Job>): Job => ({ ...EMPTY_JOB, path: "career/jobs/acme.md", company: "Acme", status: "applied", ...over });

const HAND = `---
type: job
company: Acme
applied: 2026-12-01
tags:
  - career
my_rating: 4
---

My own words about Acme.

## Log

### 2026-12-01

- Applied through the site

## Questions

- What is the team?
`;

describe("job notes", () => {
  it("keeps unknown fields and the user's own text when it saves", () => {
    const { data, body } = splitNote(editJob(HAND, { fields: { status: "talking", next: "Send resume" }, log: "Talked to Sam\nThey like Rust", prep: "### In short\n\nBe brief" }, NOW));
    expect(data).toMatchObject({ type: "job", company: "Acme", applied: "2026-12-01", tags: ["career"], my_rating: 4, status: "talking", next: "Send resume" });
    expect(body).toContain("My own words about Acme.");
    expect(section(body, "Questions")).toBe("- What is the team?");
    expect(section(body, "Log")).toBe("### 2026-12-01\n\n- Applied through the site\n\n### 2026-12-26\n\n- **14:05** Talked to Sam\n  They like Rust");
    expect(section(body, "Prep")).toBe("### In short\n\nBe brief");
  });

  it("puts a second entry of the day under the same heading and replaces only the prep", () => {
    const once = editJob(HAND, { log: "First" }, NOW);
    const twice = editJob(editJob(once, { log: "Second", prep: "Old" }, NOW), { prep: "New" }, NOW);
    expect(twice.match(/### 2026-12-26/g)).toHaveLength(1);
    expect(twice).toContain("- **14:05** First\n- **14:05** Second");
    expect(section(splitNote(twice).body, "Prep")).toBe("New");
  });

  it("clears a field instead of writing an empty one, and refuses a deleted note", () => {
    expect(splitNote(editJob(HAND, { fields: { applied: "" } }, NOW)).data).not.toHaveProperty("applied");
    expect(() => editJob(null, { log: "x" })).toThrow("no longer in your vault");
    expect(() => editJob(null, { log: "x" })).toThrow("no longer in your vault");
  });

  it("reads what it writes", () => {
    const fields = { ...EMPTY_JOB, company: "Café: Ünï #1", role: "Dev", status: "offer" as const, call_at: "2026-12-28T09:30", waiting_on: "me" as const };
    const { data } = splitNote(jobNote(fields));
    const { status, ...frontmatter } = data;
    expect(jobFrom({ path: "a.md", title: "a", status: status as string, frontmatter })).toEqual({ ...fields, path: "a.md" });
    expect(jobSlug(fields)).toBe("cafe-uni-1-dev");
  });

  it("reads dates the vault listing parsed as dates, on both backends", () => {
    expect(plain(new Date("2026-12-01T00:00:00Z"))).toBe("2026-12-01");
    expect(plain("2026-12-01T00:00:00.000Z")).toBe("2026-12-01");
    expect(timeOf(new Date("2026-12-28T15:30:00Z"))).toBe("2026-12-28T15:30");
    expect(timeOf("2026-12-28")).toBe("2026-12-28T09:00");
    expect(timeOf("2026-13-45T10:00")).toBe("");
    expect(jobFrom({ path: "a.md", title: "a", status: null, frontmatter: { type: "project" } })).toBeNull();
  });

  it("saves only what changed", () => {
    expect(changedFields(job({}), job({ next: "Call" }))).toEqual({ next: "Call" });
  });

  it.each([["submitted", "applied"], ["interviewing", "talking"], ["rejected", "closed"], ["skipped", "closed"], ["found", "idea"], ["prepared", "idea"], ["", "idea"], ["offer declined", "closed"]])("maps %s to %s", (from, to) => expect(toStatus(from)).toBe(to));
});

describe("sections", () => {
  it("does not end a section at a comment inside a code block", () => {
    const body = setSection("## Log\n\nold\n", "Prep", "```bash\n# not a heading\n```\nafter");
    expect(section(body, "Prep")).toContain("after");
    expect(section(body, "Log")).toBe("old");
  });

  it("lowers headings and closes an open code block, so later sections stay apart", () => {
    expect(demote("# A\n## B\n```\n# c")).toBe("### A\n#### B\n```\n# c\n```");
  });

  it("works with Windows line endings", () => {
    expect(section("## Log\r\n\r\n- a\r\n## Next\r\n", "Log")).toBe("- a");
  });
});

describe("needs you", () => {
  it.each<[string, Partial<Job>, string | undefined]>([
    ["7 quiet days", { waiting_on: "them", last_contact: "2026-12-19" }, "follow"],
    ["6 quiet days", { waiting_on: "them", last_contact: "2026-12-20" }, undefined],
    ["no contact since applying", { waiting_on: "them", applied: "2026-12-01" }, "follow"],
    ["a closed job", { status: "closed", waiting_on: "them", last_contact: "2026-11-01" }, undefined],
    ["a step due today", { next_date: "2026-12-26" }, "next"],
    ["a step due tomorrow", { next_date: "2026-12-27", waiting_on: "me" }, undefined],
    ["my reply", { waiting_on: "me" }, "reply"],
    ["a call in an hour", { call_at: "2026-12-26T15:00" }, "call"],
    ["a call next month", { call_at: "2027-01-26T15:00" }, undefined],
    ["a call that is over", { call_at: "2026-12-26T13:00" }, "debrief"],
  ])("%s", (_, over, kind) => expect(needOf(job(over), NOW)?.kind).toBe(kind));

  it("lists calls first and the longest silence first", () => {
    const list = needs([job({ path: "1", waiting_on: "them", last_contact: "2026-12-10" }), job({ path: "2", waiting_on: "them", last_contact: "2026-12-01" }), job({ path: "3", call_at: "2026-12-27T10:00" })], NOW);
    expect(list.map((n) => n.job.path)).toEqual(["3", "2", "1"]);
  });
});

it("searches every word over company, role and status", () => {
  const jobs = [job({ path: "1", role: "Rust Engineer" }), job({ path: "2", company: "Beta", status: "closed" })];
  expect(groupJobs(jobs, "acme rust").map((g) => [g.status, g.jobs.length])).toEqual([["applied", 1]]);
  expect(groupJobs(jobs, "closed")[0].jobs[0].company).toBe("Beta");
  expect(groupJobs(jobs, "nothing")).toEqual([]);
});
