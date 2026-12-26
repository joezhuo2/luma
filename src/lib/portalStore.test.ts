import { beforeEach, describe, expect, it, vi } from "vitest";
import { APPS_KEY, ACTIVE_KEY, portal, selectBadgeTotal } from "./portalStore";

const discord = { id: "discord", name: "Discord", url: "https://discord.com/app" };
const insta = { id: "instagram", name: "Instagram", url: "https://www.instagram.com/" };
const x = { id: "x", name: "X", url: "https://x.com/" };

function saved() {
  return JSON.parse(localStorage.getItem(APPS_KEY) ?? "null");
}

beforeEach(() => {
  localStorage.clear();
  portal._reset();
});

describe("portal store", () => {
  it("starts empty", () => {
    const s = portal.getState();
    expect(s.apps).toEqual([]);
    expect(s.activeId).toBeNull();
    expect(s.occluders).toBe(0);
    expect(s).not.toHaveProperty("theme");
  });

  it("falls back to no apps when storage holds corrupt JSON", () => {
    localStorage.setItem(APPS_KEY, "{oops");
    portal._reset();
    expect(portal.getState().apps).toEqual([]);
  });

  it("ignores a theme saved by an older version", () => {
    localStorage.setItem("luna-portal-theme", "stargate");
    localStorage.setItem(APPS_KEY, JSON.stringify([discord]));
    portal._reset();
    expect(portal.getState().apps.map((a) => a.id)).toEqual(["discord"]);
    expect(portal.getState()).not.toHaveProperty("theme");
    expect(localStorage.getItem("luna-portal-theme")).toBe("stargate");
  });

  it("adds apps, activates the new one, and persists", () => {
    portal.add(discord);
    portal.add(insta);
    portal.add(discord);
    expect(portal.getState().apps.map((a) => a.id)).toEqual(["discord", "instagram"]);
    expect(portal.getState().activeId).toBe("instagram");
    expect(saved()).toEqual([discord, insta]);
    expect(localStorage.getItem(ACTIVE_KEY)).toBe("instagram");

    portal._reset();
    expect(portal.getState().apps).toEqual([discord, insta]);
    expect(portal.getState().activeId).toBe("instagram");
  });

  it("stores keepLive only while it is on, and survives a reload", () => {
    portal.add(discord);
    portal.add(insta);
    // Off by default, and stored exactly as apps were before the setting.
    expect(saved()).toEqual([discord, insta]);

    portal.setKeepLive("discord", true);
    expect(portal.getState().apps[0].keepLive).toBe(true);
    expect(saved()).toEqual([{ ...discord, keepLive: true }, insta]);

    portal._reset();
    expect(portal.getState().apps[0].keepLive).toBe(true);

    portal.setKeepLive("discord", false);
    expect(saved()).toEqual([discord, insta]);
  });

  it("ignores keepLive for an app that is not connected", () => {
    portal.add(discord);
    portal.setKeepLive("nope", true);
    expect(saved()).toEqual([discord]);
  });

  it("stores keepLoaded only while it is off, and survives a reload", () => {
    portal.add(discord);
    portal.add(insta);
    expect(portal.getState().apps[0].keepLoaded).toBeUndefined();

    portal.setKeepLoaded("discord", false);
    expect(portal.getState().apps[0].keepLoaded).toBe(false);
    expect(saved()).toEqual([{ ...discord, keepLoaded: false }, insta]);

    portal._reset();
    expect(portal.getState().apps[0].keepLoaded).toBe(false);

    portal.setKeepLoaded("discord", true);
    expect(portal.getState().apps[0]).toEqual(discord);
    expect(saved()).toEqual([discord, insta]);
  });

  it("stores keepLive and keepLoaded side by side", () => {
    portal.add(discord);
    portal.setKeepLive("discord", true);
    portal.setKeepLoaded("discord", false);
    expect(saved()).toEqual([{ ...discord, keepLive: true, keepLoaded: false }]);
  });

  it("clears one app's badge", () => {
    portal.add(discord);
    portal.setTitle("discord", "(3) Discord");
    portal.clearBadge("discord");
    expect(portal.getState().badges).toEqual({});
  });

  it("moves the active app to a neighbour on remove", () => {
    [discord, insta, x].forEach((app) => portal.add(app));
    portal.setActive("instagram");
    portal.setTitle("instagram", "(2) Instagram");
    portal.remove("instagram");
    expect(portal.getState().activeId).toBe("x");
    expect(portal.getState().badges).toEqual({});
    portal.remove("x");
    expect(portal.getState().activeId).toBe("discord");
    portal.remove("discord");
    expect(portal.getState().activeId).toBeNull();
    expect(saved()).toEqual([]);
  });

  it("reorders only with the exact same apps", () => {
    [discord, insta, x].forEach((app) => portal.add(app));
    portal.reorder(["x", "discord", "instagram"]);
    expect(saved().map((a: { id: string }) => a.id)).toEqual(["x", "discord", "instagram"]);
    portal.reorder(["x", "discord"]);
    portal.reorder(["x", "x", "discord"]);
    portal.reorder(["x", "discord", "nope"]);
    expect(portal.getState().apps.map((a) => a.id)).toEqual(["x", "discord", "instagram"]);
  });

  it("tracks badges from titles and totals them", () => {
    portal.add(discord);
    portal.add(insta);
    portal.setTitle("discord", "(3) Discord");
    portal.setTitle("instagram", "• Instagram");
    portal.setTitle("unknown", "(9) Other");
    expect(selectBadgeTotal(portal.getState())).toBe(3);
    portal.setTitle("discord", "Discord");
    expect(selectBadgeTotal(portal.getState())).toBe("dot");
    portal.setTitle("instagram", "Instagram");
    expect(selectBadgeTotal(portal.getState())).toBeNull();
  });

  it("does not notify when a title leaves the badge unchanged", () => {
    portal.add(discord);
    portal.setTitle("discord", "(1) Discord");
    const listener = vi.fn();
    const unsubscribe = portal.subscribe(listener);
    portal.setTitle("discord", "(1) Discord | #general");
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("stores notify only while it is off, and survives a reload", () => {
    portal.add(discord);
    portal.setNotify("discord", false);
    expect(saved()).toEqual([{ ...discord, notify: false }]);
    portal._reset();
    expect(portal.getState().apps[0].notify).toBe(false);
    portal.setNotify("discord", true);
    expect(saved()).toEqual([discord]);
  });

  it("stores a reported icon and survives a reload", () => {
    portal.add(discord);
    portal.setIcon("discord", "https://discord.com/i.png");
    expect(saved()).toEqual([{ ...discord, icon: "https://discord.com/i.png" }]);
    portal._reset();
    expect(portal.getState().apps[0].icon).toBe("https://discord.com/i.png");
  });

  it("ignores an icon for an unknown app or an unchanged icon", () => {
    portal.add(discord);
    portal.setIcon("discord", "https://discord.com/i.png");
    const listener = vi.fn();
    const unsubscribe = portal.subscribe(listener);
    portal.setIcon("nope", "https://discord.com/i.png");
    portal.setIcon("discord", "https://discord.com/i.png");
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("stores apps without an icon unchanged", () => {
    portal.add(discord);
    expect(saved()).toEqual([discord]);
  });

  it("marks an app reported on its first title, even with no badge, until it is cleared", () => {
    portal.add(discord);
    const listener = vi.fn();
    const unsubscribe = portal.subscribe(listener);
    portal.setTitle("discord", "Discord");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(portal.getState().reported).toEqual({ discord: true });
    portal.clearBadge("discord");
    expect(portal.getState().reported).toEqual({});
    unsubscribe();
  });

  it("counts occluders and releases each once", () => {
    const a = portal.occlude();
    const b = portal.occlude();
    expect(portal.getState().occluders).toBe(2);
    a();
    a();
    expect(portal.getState().occluders).toBe(1);
    b();
    expect(portal.getState().occluders).toBe(0);
  });

  it("tracks whether the webview is on screen and drops it on reset", () => {
    expect(portal.getState().onScreen).toBe(false);
    const listener = vi.fn();
    const unsubscribe = portal.subscribe(listener);
    portal.setOnScreen(true);
    portal.setOnScreen(true);
    expect(portal.getState().onScreen).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    portal.setOnScreen(false);
    expect(portal.getState().onScreen).toBe(false);
    portal.setOnScreen(true);
    portal._reset();
    expect(portal.getState().onScreen).toBe(false);
    unsubscribe();
  });
});
