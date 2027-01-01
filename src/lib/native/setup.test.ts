import { describe, expect, it } from "vitest";
import { checklist, type ChecklistState, type EnvStatus } from "./setup";

const env = (over: Partial<EnvStatus> = {}): EnvStatus => ({
  GOOGLE_CLIENT_ID: true,
  GOOGLE_CLIENT_SECRET: true,
  MICROSOFT_CLIENT_ID: false,
  PLAID_CLIENT_ID: false,
  PLAID_SECRET: false,
  ...over,
});

const state = (over: Partial<ChecklistState> = {}): ChecklistState => ({
  env: env(),
  vaultChosen: true,
  calendarConnected: true,
  nimKey: true,
  launchAtLogin: true,
  installed: () => true,
  ...over,
});

describe("checklist", () => {
  it("is all done when everything is set up", () => {
    expect(checklist(state()).every((item) => item.done)).toBe(true);
  });

  it("says which keys are missing", () => {
    const noGoogle = checklist(state({ env: env({ GOOGLE_CLIENT_SECRET: false }) }));
    expect(noGoogle[0].done).toBe(false);
    expect(noGoogle[0].detail).toMatch(/Google keys are missing/);
    expect(noGoogle.find((i) => i.id === "calendar")?.detail).toMatch(/Needs the Google keys/);
  });

  it("leaves out items of uninstalled sections", () => {
    const ids = checklist(state({ installed: (m) => m !== "nebula" && m !== "archive" })).map((i) => i.id);
    expect(ids).toEqual(["keys", "calendar", "login"]);
  });

  it("treats unknown status as not done", () => {
    const items = checklist(state({ env: null, nimKey: null, launchAtLogin: null }));
    expect(items.filter((i) => !i.done).map((i) => i.id)).toEqual(["keys", "nim", "login"]);
  });
});
