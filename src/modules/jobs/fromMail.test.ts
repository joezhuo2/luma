import { describe, expect, it } from "vitest";
import type { MailItem } from "@/lib/mail/mail";
import { fieldsFromMail, mailSuggestions, roleFromSubject } from "./fromMail";
import { EMPTY_JOB, type Job } from "./model";

const mail = (over: Partial<MailItem>): MailItem => ({
  id: "m1",
  accountId: "a",
  provider: "google",
  account: "me@x.co",
  category: "job",
  confident: true,
  classifiedBy: "rules",
  from: "Acme Careers",
  fromAddress: "jobs@acme.co",
  subject: "Your application",
  snippet: "",
  receivedAt: "2026-12-20T17:00:00.000Z",
  url: "https://mail/1",
  company: "Acme Inc.",
  ...over,
});
const job = (over: Partial<Job>): Job => ({ ...EMPTY_JOB, path: "a.md", company: "Acme", status: "applied", last_contact: "2026-12-10", ...over });

describe("mail suggestions", () => {
  it("offers an application that is not tracked, once per company", () => {
    const found = mailSuggestions([mail({ jobStatus: "applied", subject: "Thanks for applying to the Rust Engineer role at Acme" }), mail({ id: "m0", receivedAt: "2026-12-01T17:00:00.000Z" })], [], []);
    expect(found).toHaveLength(1);
    expect(fieldsFromMail(found[0])).toMatchObject({ company: "Acme Inc.", role: "Rust Engineer", status: "applied", applied: "2026-12-20", waiting_on: "them", source: "mail" });
  });

  it("offers a status only when the mail is newer and moves it on", () => {
    const status = (items: MailItem[], jobs: Job[]) => mailSuggestions(items, jobs, []).map((s) => s.status);
    expect(status([mail({ jobStatus: "rejected" })], [job({})])).toEqual(["closed"]);
    expect(status([mail({ jobStatus: "rejected" })], [job({ last_contact: "2026-12-24" })])).toEqual([]);
    expect(status([mail({ jobStatus: "applied" })], [job({ status: "talking" })])).toEqual([]);
    expect(status([mail({ jobStatus: "applied" })], [job({})])).toEqual([]);
    expect(status([mail({ jobStatus: "update" })], [job({})])).toEqual([]);
    expect(status([mail({ jobStatus: "interview" })], [job({ status: "closed", last_contact: "2026-12-20" })])).toEqual([]);
  });

  it("looks past a plain update to the last mail that says a status", () => {
    const items = [mail({ id: "new", jobStatus: "update", receivedAt: "2026-12-22T17:00:00.000Z" }), mail({ jobStatus: "interview" })];
    expect(mailSuggestions(items, [job({})], []).map((s) => [s.item.id, s.status])).toEqual([["m1", "talking"]]);
  });

  it("asks which role when a company has several, unless the mail names one", () => {
    const jobs = [job({ path: "1", role: "Data Analyst" }), job({ path: "2", role: "Rust Engineer" })];
    expect(mailSuggestions([mail({ jobStatus: "rejected" })], jobs, [])[0].jobs).toHaveLength(2);
    expect(mailSuggestions([mail({ jobStatus: "rejected", snippet: "about the rust engineer role" })], jobs, [])[0].jobs.map((j) => j.path)).toEqual(["2"]);
  });

  it("leaves out dismissed and unsure mail", () => {
    expect(mailSuggestions([mail({})], [], ["m1"])).toEqual([]);
    expect(mailSuggestions([mail({ confident: false })], [], [])).toEqual([]);
  });

  it("does not bring back a company you deleted, but still moves one you track", () => {
    expect(mailSuggestions([mail({})], [], [], ["acme"])).toEqual([]);
    expect(mailSuggestions([mail({ jobStatus: "rejected" })], [job({})], [], ["acme"])).toHaveLength(1);
  });

  it("does not take the company for the role", () => {
    expect(roleFromSubject("Thank you for applying to Acme", "Acme Inc.")).toBe("");
    expect(roleFromSubject("Welcome", "Acme")).toBe("");
  });
});
