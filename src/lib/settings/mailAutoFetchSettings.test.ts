import { beforeEach, describe, expect, it } from "vitest";
import { MAIL_AUTO_FETCH_KEY, mailAutoFetchSettings, parseMailAutoFetchMinutes } from "./mailAutoFetchSettings";

beforeEach(() => {
  localStorage.clear();
  mailAutoFetchSettings._reset();
});

describe("parseMailAutoFetchMinutes", () => {
  it("reads whole numbers and clamps to a day", () => {
    expect(parseMailAutoFetchMinutes("0")).toBe(0);
    expect(parseMailAutoFetchMinutes(" 15 ")).toBe(15);
    expect(parseMailAutoFetchMinutes("1440")).toBe(1440);
    expect(parseMailAutoFetchMinutes("99999")).toBe(1440);
  });

  it("rejects negatives, fractions and non-numbers", () => {
    for (const raw of [null, "", "-5", "1.5", "abc", "10m", "NaN"]) expect(parseMailAutoFetchMinutes(raw)).toBeNull();
  });
});

describe("mailAutoFetchSettings", () => {
  it("is off by default and when storage holds garbage", () => {
    expect(mailAutoFetchSettings.getState()).toBe(0);
    localStorage.setItem(MAIL_AUTO_FETCH_KEY, "-3");
    mailAutoFetchSettings._reset();
    expect(mailAutoFetchSettings.getState()).toBe(0);
  });

  it("saves a valid value and ignores an invalid one", () => {
    expect(mailAutoFetchSettings.setMinutes("30")).toBe(true);
    expect(localStorage.getItem(MAIL_AUTO_FETCH_KEY)).toBe("30");
    expect(mailAutoFetchSettings.setMinutes("-1")).toBe(false);
    mailAutoFetchSettings._reset();
    expect(mailAutoFetchSettings.getState()).toBe(30);
  });
});
