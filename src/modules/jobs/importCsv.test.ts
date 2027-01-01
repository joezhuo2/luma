import { describe, expect, it } from "vitest";
import { splitNote } from "@/lib/obsidian/frontmatter";
import { importedNote, planImport, readJobsCsv } from "./importCsv";
import { EMPTY_JOB, type Job } from "./model";
import { section } from "./noteBody";

const CSV = `role,company,status,date,url,extra,furthest_round,notes,score
"Engineer, Backend",Acme,submitted,2026-11-12,https://a.co,zzz,0,"said ""hi""
second line",77
Engineer,Beta,submitted,2026-11-13,,,1,,
engineer, backend is broken
"ENGINEER, backend",ACME,rejected,2026-11-20,,,0,,
Intern,Gamma,skipped,2026-11-14,,,0,,
Intern,,found,,,,,,
`;

const tracked = (over: Partial<Job>): Job => ({ ...EMPTY_JOB, path: "Jobs/acme.md", company: "acme", role: "Engineer,  Backend", ...over });

describe("CSV import", () => {
  it("reads quotes, commas and line breaks inside cells, in any column order", () => {
    const { jobs, unreadable, repeated } = readJobsCsv(CSV.replace("engineer, backend is broken\n", ""));
    expect(jobs).toHaveLength(3);
    expect([unreadable, repeated]).toEqual([1, 1]);
    expect(jobs[1].fields).toMatchObject({ company: "Beta", status: "talking", waiting_on: "them", applied: "2026-11-13" });
    expect(jobs[2]).toMatchObject({ skipped: true, fields: { status: "closed", applied: "" } });
  });

  it("keeps the furthest status of a repeated row", () => {
    expect(readJobsCsv(CSV).jobs[0].fields).toMatchObject({ role: "ENGINEER, backend", status: "closed" });
  });

  it("puts the notes in the log on the date of the row", () => {
    const [row] = readJobsCsv(CSV.split("\n").slice(0, 3).join("\n")).jobs;
    const { data, body } = splitNote(importedNote(row, "2026-12-26"));
    expect(data).toMatchObject({ type: "job", company: "Acme", role: "Engineer, Backend", imported: "applied" });
    expect(section(body, "Log")).toBe('### 2026-11-12\n\n- said "hi"\n  second line\n  Score 77');
  });

  it("refuses a file without companies", () => expect(() => readJobsCsv("a,b\n1,2")).toThrow("no company column"));

  const row = (status: string) => readJobsCsv(`company,role,status,url\nAcme,"Engineer, Backend",${status},https://a.co`).jobs;

  it("never creates a job that is already tracked, whatever the case or spacing", () => {
    const plan = planImport(row("submitted"), [tracked({ status: "applied", url: "https://a.co" })]);
    expect([plan.create.length, plan.update.length, plan.same]).toEqual([0, 0, 1]);
  });

  it("moves a status it wrote itself, and leaves one changed by hand", () => {
    const moved = planImport(row("rejected"), [tracked({ status: "applied", imported: "applied", url: "x" })]).update;
    expect(moved[0].fields).toEqual({ status: "closed", imported: "closed", waiting_on: "" });
    expect(planImport(row("rejected"), [tracked({ status: "talking", imported: "applied", url: "x" })]).update).toEqual([]);
    expect(planImport(row("rejected"), [tracked({ status: "applied", url: "x" })]).update).toEqual([]);
  });

  it("fills only blanks", () => {
    expect(planImport(row("submitted"), [tracked({ status: "offer" })]).update[0].fields).toEqual({ url: "https://a.co" });
  });
});
