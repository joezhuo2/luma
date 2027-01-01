import { describe, expect, it } from "vitest";
import type { MailItem } from "@/lib/mail/mail";
import { mailSuggestions, openRows } from "./fromMail";
import { EMPTY_JOB, type Job } from "./model";
import { linksTo } from "./chatStore";
import { makeCards, patchRows, planSync, readTracker, rowPatch, sortCards, tabOf } from "./tracker";

const HEAD = "date,company,role,url,source,score,status,furthest_round,resume,notes\n";
const CSV = `${HEAD}2026-12-01,Acme,"Engineer, Intern",https://a.co/1,web,81,submitted,0,me/r.pdf,"Said ""hi""
on two lines"
2026-12-02,Bolt,Dev,https://b.co/2,web,40.5,skipped,,,far away
2026-12-03,Cove,Dev,https://c.co/3,web,77,found,,,
2026-12-04,Dune,Dev,https://d.co/4,web,70,submitted,1,,
`;
const job = (over: Partial<Job>): Job => ({ ...EMPTY_JOB, path: "a.md", company: "Acme", status: "applied", ...over });

describe("tracker file", () => {
  it("reads rows and changes one without touching the others", () => {
    const rows = readTracker(CSV);
    expect(rows.map((r) => [r.company, r.state, r.score, r.round])).toEqual([["Acme", "submitted", 81, 0], ["Bolt", "skipped", 40.5, 0], ["Cove", "found", 77, 0], ["Dune", "interviewing", 70, 1]]);
    const after = patchRows(CSV, new Map([[2, { status: "submitted", notes: "a, b" }]]));
    expect(after).toBe(CSV.replace("77,found,,,", '77,submitted,,,"a, b"'));
    expect(patchRows(CSV, new Map([[0, { status: "offer" }]]))).toBe(CSV.replace("81,submitted", "81,offer"));
    const windows = CSV.replace(/\n/g, "\r\n");
    expect(patchRows(windows, new Map([[1, { status: "found" }]]))).toBe(windows.replace("40.5,skipped", "40.5,found"));
    expect(readTracker("")).toEqual([]);
  });

  it("sends a date and a round only when they move on", () => {
    expect(rowPatch({ state: "prepared", round: 0, date: "2026-12-01" }, "submitted", 0, "2026-12-20")).toEqual({ status: "submitted", date: "2026-12-20" });
    expect(rowPatch({ state: "interviewing", round: 2, date: "2026-12-01" }, "rejected", 0, "2026-12-20")).toEqual({ status: "rejected" });
    expect(rowPatch({ state: "submitted", round: 0, date: "" }, "offer", 0, "")).toEqual({ status: "offer", furthest_round: "4" });
  });

  it("sorts finds by score and sends every state to a tab", () => {
    const cards = makeCards(readTracker(CSV), [job({ path: "x.md", company: "Echo", status: "closed" })]);
    expect(cards.map(tabOf)).toEqual(["applied", "skipped", "found", "interviews", "rejected"]);
    expect(sortCards(cards, "found")[0].company).toBe("Acme");
  });

  it("links the postings an answer added or changed, best score first", () => {
    const after = `${patchRows(CSV, new Map([[0, { status: "rejected" }]]))}2026-12-05,Fern,Dev,https://f.co,web,90,found,,,\n2026-12-05,Gale,Dev,https://g.co,web,10,skipped,,,\n`;
    expect(linksTo(CSV, after).map((l) => l.label)).toEqual(["Fern, Dev", "Acme, Engineer, Intern"]);
    expect(linksTo(CSV, CSV)).toEqual([]);
  });
});

describe("tracker and notes in step", () => {
  const plan = (jobs: Job[], csv = CSV) => planSync(readTracker(csv), jobs, "2026-12-29");

  it("makes notes only for what was sent, and takes a lone note without a role as the same application", () => {
    expect(plan([]).create.map((r) => r.company)).toEqual(["Acme", "Dune"]);
    const done = plan([job({ company: "Acme Inc." })]);
    expect(done.create.map((r) => r.company)).toEqual(["Dune"]);
    expect(done.jobs[0].fields).toEqual({ role: "Engineer, Intern", url: "https://a.co/1", source: "web", imported: "applied" });
    expect(done.rows.size).toBe(0);
  });

  it("lets the side that moved last win", () => {
    const acme = { role: "Engineer, Intern", url: "https://a.co/1", source: "web" };
    expect([...plan([job({ ...acme, status: "talking", imported: "applied" })]).rows]).toEqual([[0, { status: "interviewing", furthest_round: "1" }]]);
    const rejected = CSV.replace("81,submitted", "81,rejected");
    const moved = plan([job({ ...acme, imported: "applied", waiting_on: "them" })], rejected);
    expect(moved.rows.size).toBe(0);
    expect(moved.jobs[0].fields).toEqual({ status: "closed", waiting_on: "", imported: "closed" });
    expect([...plan([job({ ...acme, status: "applied", imported: "closed" })], rejected).rows]).toEqual([[0, { status: "submitted" }]]);
  });

  it("is done after one round", () => {
    const done = planSync(readTracker(CSV), [job({ role: "Engineer, Intern", url: "https://a.co/1", source: "web", imported: "applied" }), job({ path: "d.md", company: "Dune", role: "Dev", url: "https://d.co/4", source: "web", status: "talking", imported: "talking" })], "2026-12-29");
    expect(done).toEqual({ create: [], jobs: [], rows: new Map() });
  });
});

describe("mail about postings in the tracker", () => {
  const mail = (over: Partial<MailItem>) => ({ id: "m", category: "job", confident: true, from: "Cove", fromAddress: "a@cove.co", company: "Cove", subject: "Thanks for applying", snippet: "", receivedAt: "2026-12-20T17:00:00.000Z", url: "", jobStatus: "applied", ...over }) as MailItem;
  const open = openRows(readTracker(CSV));

  it("moves a found posting, and only a named one when the company already has an application", () => {
    expect(mailSuggestions([mail({})], [], [], [], open)[0].jobs.map((j) => j.path)).toEqual(["tracker:2"]);
    const known = [job({ company: "Cove", role: "Analyst", last_contact: "2026-12-10" })];
    expect(mailSuggestions([mail({})], known, [], [], open)).toEqual([]);
    expect(mailSuggestions([mail({ snippet: "the dev role" })], known, [], [], open)[0].jobs.map((j) => j.path)).toEqual(["tracker:2"]);
    expect(mailSuggestions([mail({ receivedAt: "2026-11-20T17:00:00.000Z" })], [], [], [], open)).toEqual([]);
  });
});
