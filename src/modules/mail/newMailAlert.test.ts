import { describe, expect, it } from "vitest";
import type { MailItem } from "@/lib/mail/mail";
import { newMailAlert } from "./newMailAlert";

const mail = (id: string, from: string, subject: string, hour: number) =>
  ({ id, from, subject, receivedAt: new Date(2026, 11, 9, hour).toISOString() }) as MailItem;

const a = mail("a", "Bank", "Statement ready", 8);
const b = mail("b", "Shop", "Your order shipped", 9);
const c = mail("c", "Recruiter", "Interview invite", 10);
const d = mail("d", "Gas Co", "", 11);

describe("newMailAlert", () => {
  it("stays silent on the first load", () => {
    expect(newMailAlert(null, [a, b])).toBeNull();
  });

  it("stays silent when nothing is new", () => {
    expect(newMailAlert(new Set(["a", "b"]), [a, b])).toBeNull();
    expect(newMailAlert(new Set(["a", "b"]), [a])).toBeNull();
  });

  it("names the sender and subject of one new mail", () => {
    expect(newMailAlert(new Set(["a"]), [a, b])).toEqual({ key: "mail:b", title: "New mail from Shop", body: "Your order shipped" });
  });

  it("adds what the mail says, cleaned and cut", () => {
    const says = (snippet: string) => newMailAlert(new Set(), [{ ...b, snippet }])!.body;
    expect(says("It&#39;s on   the way &amp; due Friday\u200c \u034f\u200c")).toBe("Your order shipped\nIt's on the way & due Friday");
    expect(says(" \u200c\u034f ")).toBe("Your order shipped");
    expect(says("a &amp;lt; b &#99999999; c")).toBe("Your order shipped\na &lt; b c");
    expect(says("é".repeat(200))).toBe(`Your order shipped\n${"é".repeat(160)}…`);
  });

  it("counts several new mails and shows the newest two", () => {
    expect(newMailAlert(new Set(["a"]), [a, b, d, { ...c, snippet: "Can you talk on Monday?" }])).toEqual({
      key: "mail:b,c,d",
      title: "3 new emails",
      body: "Gas Co: (No subject)\nRecruiter: Interview invite · Can you talk on Monday?",
    });
  });
});
