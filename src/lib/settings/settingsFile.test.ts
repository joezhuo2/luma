import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UNDO_KEY, applyImport, canUndoImport, collectSettings, exportSettings, isSettingKey, leftOut, planImport, undoImport } from "./settingsFile";

beforeEach(() => localStorage.clear());

const file = (settings: unknown, extra = {}) => JSON.stringify({ app: "luna", kind: "settings", version: 1, settings, ...extra });

describe("what counts as a setting", () => {
  it.each(["luna-theme", "luna-look", "luna-keymap", "luna-header-actions", "luna-home-layout", "luna-cards-vault", "luna-backdrop-orbit", "luna-chart-styles", "luna-mail-auto-fetch", "luna-orbit-day-drafts", "luna-posts-draft-count", "luna-perf-free-cache", "luna-perf-cache-minutes", "luna-perf-cache-calendar"])("%s is", (key) => {
    expect(isSettingKey(key)).toBe(true);
  });

  it.each([
    "luna-api-token", "luna-session", "luna-plaid-secret", "luna-ai-api-key", "luna-observatory-chats", "luna-observatory-ask-chats", "luna-posts-chat-draft",
    "luna-jobs-chat-images", "luna-nebula-active-chat", "luna-mail-cache", "luna-mail-seen-at", "luna-box-draft", "luna-note-draft:Private.md", "luna-jobs-form:new",
    "luna-offline-queue:local", "luna-orbit-reflection:week-1", "luna-legacy", "luna:mail-connected", "sb-abc-auth-token", "other", UNDO_KEY,
    "luna-something-new", "luna-journal", "luna-notes", "luna-wishlist", "luna-orbit-today-drafts", "luna-cards-", "luna-cards-a:b",
  ])("%s is not", (key) => {
    expect(isSettingKey(key)).toBe(false);
  });
});

describe("export", () => {
  it("keeps settings, and never secrets, mail, chats or unknown keys", () => {
    localStorage.setItem("luna-theme", "orbit");
    localStorage.setItem("luna-cards-vault", '{"cards":["a"]}');
    localStorage.setItem("luna-observatory-chats", '[{"text":"private chat"}]');
    localStorage.setItem("luna-mail-cache", "private mail");
    localStorage.setItem("luna-journal", "private journal");
    localStorage.setItem("luna-ledger", '{"nested":[{"refreshToken":"abc"}]}');
    localStorage.setItem("luna-vault", `{"note":"ghp_${"a".repeat(36)}"}`);
    localStorage.setItem("sb-x-auth-token", "private session");
    const text = exportSettings();
    expect(JSON.parse(text).settings).toEqual({ "luna-theme": "orbit", "luna-cards-vault": '{"cards":["a"]}' });
    expect(text).not.toMatch(/private|ghp_|refreshToken/);
    expect(leftOut()).toEqual(["Ledger", "Vault"]);
  });

  it.each(["https://a.b/?access_token=abc", "https://a.b/#id_token=abc", "https://a.b/?x=1&api_key=abc", "https://a.b/?sig=abc", "https://me:pw@a.b/"])("leaves out a web address with a secret in it: %s", (url) => {
    localStorage.setItem("luna-portal-apps", JSON.stringify([{ id: "a", url }]));
    expect(collectSettings()).toEqual({});
    applyImport(planImport(file({ "luna-portal-apps": "[]" })));
    expect(localStorage.getItem("luna-portal-apps")).toContain(url);
  });

  it("keeps a plain web address", () => {
    localStorage.setItem("luna-portal-apps", '[{"url":"https://a.b:8080/x?tab=1&keyboard=us"}]');
    expect(Object.keys(collectSettings())).toEqual(["luna-portal-apps"]);
  });
});

describe("The Orbit's day drafts", () => {
  const KEY = "luna-orbit-day-drafts";
  const saved = { on: false, since: "2026-12-01", done: [], announced: null, drafts: { "2026-12-30": { text: "private day", notes: "private notes" } } };

  it("exports only the switch, and import leaves the drafts alone", () => {
    localStorage.setItem(KEY, JSON.stringify(saved));
    const text = exportSettings();
    expect(JSON.parse(text).settings).toEqual({ [KEY]: '{"on":false}' });
    applyImport(planImport(file({})));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ ...saved, on: true });
    undoImport();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(saved);
  });
});

describe("import", () => {
  it("shows what changes, applies it, and can be undone", () => {
    localStorage.setItem("luna-theme", "orbit");
    localStorage.setItem("luna-look", '{"app":{}}');
    localStorage.setItem("luna-observatory-chats", "[1]");
    const before = collectSettings();
    const plan = planImport(file({ "luna-theme": "default", "luna-nav": "[]", "luna-observatory-chats": "[]", "luna-api-token": "x" }));
    expect(plan.changes.map((c) => [c.key, c.kind])).toEqual([["luna-look", "removed"], ["luna-nav", "added"], ["luna-theme", "changed"]]);
    expect(plan.skipped).toBe(2);
    expect(collectSettings()).toEqual(before);

    applyImport(plan);
    expect(collectSettings()).toEqual({ "luna-theme": "default", "luna-nav": "[]" });
    expect(localStorage.getItem("luna-observatory-chats")).toBe("[1]");
    expect(localStorage.getItem("luna-api-token")).toBeNull();
    expect(canUndoImport()).toBe(true);

    undoImport();
    expect(collectSettings()).toEqual(before);
    expect(canUndoImport()).toBe(false);
  });

  it("reads back its own export with nothing to change", () => {
    localStorage.setItem("luna-theme", "orbit");
    expect(planImport(exportSettings()).changes).toEqual([]);
  });

  it.each(["", "{", "[]", "null", '{"app":"other"}', file(null), file([]), file({ "luna-look": 4 }), file({ "luna-look": '{"app":' }), file({}, { version: 99 })])("refuses a broken file and changes nothing: %s", (text) => {
    localStorage.setItem("luna-theme", "orbit");
    expect(() => planImport(text)).toThrow();
    expect({ ...localStorage }).toEqual({ "luna-theme": "orbit" });
  });

  it("never touches keys it does not know", () => {
    localStorage.setItem("luna-wishlist", "[1]");
    applyImport(planImport(file({ "luna-nav": "[]", "luna-wishlist": "[]" })));
    undoImport();
    expect(localStorage.getItem("luna-wishlist")).toBe("[1]");
  });

  it("puts everything back when storage runs out halfway", () => {
    const data = new Map([["luna-theme", "orbit"]]);
    const store = {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (k === "luna-sounds") throw new Error("full");
        data.set(k, v);
      },
      removeItem: (k: string) => void data.delete(k),
    };
    expect(() => applyImport(planImport(file({ "luna-nav": "[]", "luna-sounds": "2" }), store), store)).toThrow(/full/);
    expect([...data]).toEqual([["luna-theme", "orbit"]]);
  });
});

describe("the focus timer", () => {
  const KEY = "luna-pomodoro";
  const running = () => ({ phase: "focus", running: true, remaining: 1500, workDuration: 1500, breakDuration: 300, task: { id: "t", title: "Private task" }, endsAt: Date.now() + 1_000_000, focusStartedAt: Date.now() - 500_000, focusLogged: 0 });
  const lengths = (workDuration: number, breakDuration: number) => JSON.stringify({ workDuration, breakDuration });
  const reopen = async () => {
    vi.resetModules();
    return (await import("../tasks/pomodoro")).pomodoro;
  };

  it("exports only its lengths, never the session or the task", () => {
    localStorage.setItem(KEY, JSON.stringify({ ...running(), workDuration: 3000 }));
    const text = exportSettings();
    expect(JSON.parse(text).settings).toEqual({ [KEY]: lengths(3000, 300) });
    expect(text).not.toMatch(/Private task|endsAt|running/);
  });

  it("takes only the lengths from a file", () => {
    const plan = planImport(file({ [KEY]: JSON.stringify({ ...running(), workDuration: 3000 }) }));
    expect(plan.settings).toEqual({ [KEY]: lengths(3000, 300) });
  });

  it.each([600, 3000])("leaves a running session alone and uses %i seconds afterwards", async (work) => {
    const before = running();
    localStorage.setItem(KEY, JSON.stringify(before));
    applyImport(planImport(file({ [KEY]: lengths(work, 120) })));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject(before);
    expect(collectSettings()).toEqual({ [KEY]: lengths(work, 120) });
    expect(planImport(file({ [KEY]: lengths(work, 120) })).changes).toEqual([]);

    const timer = await reopen();
    expect(timer.getState()).toMatchObject({ running: true, workDuration: 1500, task: before.task });
    expect(timer.endsAt()).toBe(before.endsAt);
    timer.reset();
    expect(timer.getState()).toMatchObject({ running: false, remaining: work, workDuration: work, breakDuration: 120 });
    expect(JSON.parse(localStorage.getItem(KEY)!)).not.toHaveProperty("pending");
  });

  it("leaves a paused session alone, and undo brings the old lengths back", async () => {
    localStorage.setItem(KEY, JSON.stringify({ ...running(), running: false, endsAt: null, remaining: 700, workDuration: 1800 }));
    applyImport(planImport(file({})));
    expect(collectSettings()).toEqual({});
    undoImport();
    expect(collectSettings()).toEqual({ [KEY]: lengths(1800, 300) });
    expect((await reopen()).getState()).toMatchObject({ running: false, remaining: 700, workDuration: 1800 });
  });

  it("uses new lengths at once when idle", async () => {
    applyImport(planImport(file({ [KEY]: lengths(3000, 600) })));
    expect((await reopen()).getState()).toMatchObject({ running: false, remaining: 3000, workDuration: 3000, breakDuration: 600, task: null });
  });
});

describe("every luna- key in the code", () => {
  const NOT_SETTINGS = new Set(`
    atmosphere box-draft fun-active fun-results habit-auto-decided hints-dismissed jobs-chat-draft jobs-chat-images jobs-chat-last jobs-chat-quote jobs-debrief
    jobs-deleted jobs-dismissed jobs-form jobs-skill-form jobs-state last-version ledger-ai-analysis ledger-read legacy mail-seen-at nebula-active-chat note-draft notified now-bar
    observatory-ask-chats observatory-chats observatory-marks offline-queue onboarding-dismissed orbit-auto-exported orbit-habit-notes orbit-notified orbit-reflection orbit-seen
    orbit-today-drafts portal-active presets-unsaved posts-answer posts-changed posts-chat-draft posts-chat-images posts-chat-last posts-chat-quote posts-editing posts-reel posts-reel-answer
    posts-reel-editing posts-reel-links posts-reels-sent posts-results posts-rules-found posts-rules-paste posts-sent recent-commands recents reel-covers semantic
    settings-nav-open settings-section settings-undo wishlist wishlist-damaged wishlist-damaged-seen wishlist-draft
  `.trim().split(/\s+/).map((name) => `luna-${name}`));

  it("is a setting in settingsFile.ts or listed here as not one", () => {
    const keys = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .flatMap((f) => [...readFileSync(join("src", f), "utf8").matchAll(/["'`](luna-[a-z0-9-]*[a-z0-9])(?=["'`:])/g)].map((m) => m[1]));
    expect([...new Set(keys)].filter((key) => !isSettingKey(key) && !NOT_SETTINGS.has(key)).sort()).toEqual([]);
  }, 30_000);
});
