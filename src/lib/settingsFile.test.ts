import { beforeEach, describe, expect, it, vi } from "vitest";
import { UNDO_KEY, applyImport, canUndoImport, collectSettings, exportSettings, isSettingKey, planImport, undoImport } from "./settingsFile";

beforeEach(() => localStorage.clear());

const file = (settings: unknown, extra = {}) => JSON.stringify({ app: "luna", kind: "settings", version: 1, settings, ...extra });

describe("what counts as a setting", () => {
  it.each(["luna-theme", "luna-look", "luna-keymap", "luna-header-actions", "luna-home-layout", "luna-card-layout-vault", "luna-chart-styles", "luna-mail-auto-fetch", "luna-orbit-day-drafts", "luna-posts-draft-count", "luna-something-new"])("%s is", (key) => {
    expect(isSettingKey(key)).toBe(true);
  });

  it.each([
    "luna-api-token", "luna-session", "luna-plaid-secret", "luna-ai-api-key", "luna-observatory-chats", "luna-observatory-ask-chats", "luna-posts-chat-draft",
    "luna-jobs-chat-images", "luna-nebula-active-chat", "luna-mail-cache", "luna-mail-seen-at", "luna-box-draft", "luna-note-draft:Private.md", "luna-jobs-form:new",
    "luna-offline-queue:local", "luna-orbit-reflection:week-1", "luna-legacy", "luna:mail-connected", "sb-abc-auth-token", "other", UNDO_KEY,
  ])("%s is not", (key) => {
    expect(isSettingKey(key)).toBe(false);
  });
});

describe("export", () => {
  it("keeps settings, also ones added later, and never secrets, mail or chats", () => {
    localStorage.setItem("luna-theme", "orbit");
    localStorage.setItem("luna-new-layout", '{"cards":["a"]}');
    localStorage.setItem("luna-observatory-chats", '[{"text":"private chat"}]');
    localStorage.setItem("luna-mail-cache", "private mail");
    localStorage.setItem("luna-future", '{"nested":[{"refreshToken":"abc"}]}');
    localStorage.setItem("luna-other", `{"note":"ghp_${"a".repeat(36)}"}`);
    localStorage.setItem("sb-x-auth-token", "private session");
    const text = exportSettings();
    expect(JSON.parse(text).settings).toEqual({ "luna-theme": "orbit", "luna-new-layout": '{"cards":["a"]}' });
    expect(text).not.toMatch(/private|ghp_|refreshToken/);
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

  it("puts everything back when storage runs out halfway", () => {
    const data = new Map([["luna-theme", "orbit"]]);
    const store = {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (k === "luna-zoom") throw new Error("full");
        data.set(k, v);
      },
      removeItem: (k: string) => void data.delete(k),
    };
    expect(() => applyImport(planImport(file({ "luna-nav": "[]", "luna-zoom": "2" }), store), store)).toThrow(/full/);
    expect([...data]).toEqual([["luna-theme", "orbit"]]);
  });
});

describe("the focus timer", () => {
  const KEY = "luna-pomodoro";
  const running = () => ({ phase: "focus", running: true, remaining: 1500, workDuration: 1500, breakDuration: 300, task: { id: "t", title: "Private task" }, endsAt: Date.now() + 1_000_000, focusStartedAt: Date.now() - 500_000, focusLogged: 0 });
  const lengths = (workDuration: number, breakDuration: number) => JSON.stringify({ workDuration, breakDuration });
  const reopen = async () => {
    vi.resetModules();
    return (await import("./pomodoro")).pomodoro;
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
