import { afterEach, describe, expect, it } from "vitest";
import { appActivity, startAppActivity } from "./appActivity";

const has = (name: string) => document.documentElement.classList.contains(name);

describe("appActivity", () => {
  afterEach(() => appActivity._setWindowShown(true));

  it("rests only while the window is away and wakes with it", () => {
    startAppActivity();
    appActivity._setWindowShown(false);
    expect([has("app-hidden"), has("app-resting")]).toEqual([true, false]);
    appActivity._setWindowShown(false, true);
    expect([has("app-hidden"), has("app-resting")]).toEqual([true, true]);
    appActivity._setWindowShown(true, true);
    expect([has("app-hidden"), has("app-resting")]).toEqual([false, false]);
  });

  it("counts as seen from the first time the window is shown, and stays so", () => {
    appActivity._setWindowShown(false, false, false);
    expect(appActivity.getState().seen).toBe(false);
    appActivity._setWindowShown(true, false, false);
    expect(appActivity.getState().seen).toBe(true);
    appActivity._setWindowShown(false, true);
    expect(appActivity.getState().seen).toBe(true);
  });
});
