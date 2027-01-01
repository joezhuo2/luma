import { beforeEach, describe, expect, it } from "vitest";
import { isUnreadMail, mailRead, MAIL_READ_KEY } from "./mailRead";

const old = { receivedAt: "2026-11-15T10:00:00.000Z" };
const fresh = { receivedAt: "2026-11-16T10:00:00.000Z" };
const unread = () => [old, fresh].filter((m) => isUnreadMail(m, mailRead.getState())).length;

describe("read mail", () => {
  beforeEach(() => {
    localStorage.clear();
    mailRead._reset();
  });

  it("starts with everything new and clears it for good", () => {
    expect(unread()).toBe(2);
    mailRead.markAll(Date.parse("2026-11-16T12:00:00.000Z"));
    expect(unread()).toBe(0);
    mailRead._reset();
    expect(unread()).toBe(0);
  });

  it("reads the time an older version saved", () => {
    localStorage.setItem(MAIL_READ_KEY, "2026-11-16T00:00:00.000Z");
    mailRead._reset();
    expect(unread()).toBe(1);
  });
});
