import { act, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { section } from "@/modules/jobs/noteBody";
import { assistantSettings } from "@/lib/settings/assistantSettings";
import { EMPTY_POST, postNote, type Post } from "./model";

const mocks = vi.hoisted(() => ({ files: new Map<string, string>(), askAi: vi.fn(), notify: vi.fn() }));

vi.mock("@/lib/ai/ai", async (original) => ({ ...(await original<typeof import("@/lib/ai/ai")>()), askAi: mocks.askAi }));
vi.mock("@/lib/app/notifications", () => ({ deliver: mocks.notify }));
vi.mock("@/hooks/useVault", async (original) => ({
  ...(await original<typeof import("@/hooks/useVault")>()),
  fetchVaultNotes: async () => [...mocks.files.keys()].map((path) => ({ path, mtime: mocks.files.get(path)!.length, status: "queued", frontmatter: { type: "post" } })),
}));
vi.mock("@/lib/obsidian/noteFiles", async (original) => ({
  ...(await original<typeof import("@/lib/obsidian/noteFiles")>()),
  readNoteOrNull: async (path: string) => (mocks.files.has(path) ? { path, content: mocks.files.get(path), mtime: 1 } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => void mocks.files.set(path, change(mocks.files.get(path) ?? null)),
}));

import PostReminder from "./PostReminder";
import { POSTS_CHANGED } from "./queue";
import { useLearning } from "./usePosts";
import { OLD } from "./testFolders";

const posts: Post[] = [1, 2, 3, 4, 5].map((n) => ({ ...EMPTY_POST, path: `p${n}.md`, text: `Post ${n}`, date: "2026-12-20T09:00", status: "posted", views: n * 10 }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 26, 14, 0));
  localStorage.clear();
  mocks.files.clear();
  mocks.askAi.mockReset();
  mocks.notify.mockReset();
  assistantSettings.set({ aiProvider: "none" });
});
afterEach(() => vi.useRealTimers());

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("learning", () => {
  const start = () => renderHook(() => useLearning({ posts, folders: OLD, guides: { x: [], linkedin: [] }, ready: true, onLearned: () => undefined }));

  it("writes the numbers without an AI, once, then waits an hour", async () => {
    const { result } = start();
    await wait(60_000);
    expect(mocks.files.size).toBe(0);
    act(() => result.current.touch());
    await wait(31_000);
    const note = mocks.files.get("Posts/_lessons.md")!;
    expect(section(note, "Numbers")).toContain("median 30 views");
    mocks.files.clear();
    act(() => result.current.touch());
    await wait(30 * 60_000);
    expect(mocks.files.size).toBe(0);
    await wait(31 * 60_000);
    expect(mocks.files.size).toBe(1);
    expect(mocks.askAi).not.toHaveBeenCalled();
  });

  it("picks up what was left when the page was closed, and keeps the numbers when the AI fails", async () => {
    assistantSettings.set({ aiProvider: "claude" });
    mocks.askAi.mockRejectedValue(new Error("offline"));
    const first = start();
    act(() => first.result.current.touch());
    first.unmount();
    await wait(60_000);
    expect(mocks.files.size).toBe(0);
    const { result } = start();
    await wait(6000);
    expect(mocks.files.size).toBe(1);
    expect(result.current).toMatchObject({ busy: false, error: "offline" });
    await wait(3 * 60 * 60_000);
    expect(mocks.askAi).toHaveBeenCalledTimes(1);
  });
});

describe("queue reminder", () => {
  it("waits with one timer and reminds at the time", async () => {
    render(<PostReminder />);
    await wait(21_000);
    expect(vi.getTimerCount()).toBe(0);
    mocks.files.set("Posts/a.md", postNote({ ...EMPTY_POST, status: "queued", scheduled: "2026-12-26T15:00" }, "Hello"));
    act(() => void window.dispatchEvent(new Event(POSTS_CHANGED)));
    await wait(2000);
    expect(vi.getTimerCount()).toBe(1);
    const shown = () => mocks.notify.mock.calls.flatMap(([alerts]) => alerts);
    expect(shown()).toEqual([]);
    await wait(60 * 60_000);
    expect(shown()).toEqual([{ key: "post:Posts/a.md:2026-12-26T15:00", title: "Time to post on X", body: "Hello" }]);
  });
});
