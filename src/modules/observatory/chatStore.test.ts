import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteChat, restoreChats, saveChat } from "./chatStore";
import { setObservatoryChatCap } from "./settings";

const KEY = "luna-observatory-chats";
const turns = (text: string) => [
  { role: "user" as const, text: "q" },
  { role: "assistant" as const, text },
];
const image = { name: "calc page 2", mediaType: "image/jpeg" as const, data: "AAAA" };
const stored = () => (JSON.parse(localStorage.getItem(KEY) ?? "[]") as { id: string }[]).map((c) => c.id);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  localStorage.clear();
  setObservatoryChatCap(5);
});
afterEach(() => vi.useRealTimers());

const save = (id: string, resource = "a.pdf", extra = {}) => {
  vi.advanceTimersByTime(10);
  saveChat({ id, resource, turns: turns(id), ...extra });
};

describe("chat store", () => {
  it("restores a resource's chats with their image, capture and turns", () => {
    save("pdf:a.pdf");
    save("region:1", "a.pdf", { image, capture: { page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.4 } });
    save("region:2", "b.pdf", { image });
    const mine = restoreChats("a.pdf");
    expect(mine.map((c) => c.id)).toEqual(["pdf:a.pdf", "region:1"]);
    expect(mine[1]).toMatchObject({ image, capture: { page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.4 } });
    expect(mine[1]!.turns[1]!.text).toBe("region:1");
  });

  it("keeps one total across resources, newest used first, default 5", () => {
    for (const [i, r] of ["a", "b", "a", "b", "a", "b", "a"].entries()) save(`c${i}`, `${r}.pdf`);
    expect(stored()).toEqual(["c6", "c5", "c4", "c3", "c2"]);
    save("c2", "a.pdf");
    expect(stored()[0]).toBe("c2");
    expect(stored()).toHaveLength(5);
  });

  it("follows the Saved AI chats setting and trims on the next save", () => {
    for (let i = 0; i < 5; i++) save(`c${i}`);
    setObservatoryChatCap(2);
    save("c9");
    expect(stored()).toEqual(["c9", "c4"]);
  });

  it("drops the oldest chats past a size limit, so other saved data keeps its room", () => {
    for (const id of ["r1", "r2", "r3"]) save(`region:${id}`, "a.pdf", { image: { ...image, data: "x".repeat(1_000_000) } });
    expect(stored()).toEqual(["region:r3", "region:r2"]);
  });

  it("opening a resource marks its chats as newly used", () => {
    save("old", "a.pdf");
    for (let i = 0; i < 4; i++) save(`n${i}`, "b.pdf");
    vi.advanceTimersByTime(10);
    restoreChats("a.pdf");
    save("fresh", "b.pdf");
    expect(stored()).toContain("old");
    expect(stored()).not.toContain("n0");
  });

  it("deletes a closed chat", () => {
    save("a1");
    save("a2");
    deleteChat("a1");
    expect(stored()).toEqual(["a2"]);
  });

  it("drops the oldest chats on a quota failure instead of throwing", () => {
    for (let i = 0; i < 3; i++) save(`c${i}`);
    const real = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === KEY && (JSON.parse(v) as unknown[]).length > 2) throw new DOMException("full", "QuotaExceededError");
      real.call(this, k, v);
    });
    expect(() => save("c3")).not.toThrow();
    expect(stored()).toEqual(["c3", "c2"]);
    spy.mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(() => save("c4")).not.toThrow();
    spy.mockRestore();
  });

  it("ignores corrupt storage and chats without a completed turn", () => {
    localStorage.setItem(KEY, "{oops");
    expect(restoreChats("a.pdf")).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify([{ id: "x", resource: "a.pdf", turns: [] }, { id: "y", resource: "a.pdf", turns: [{ role: "robot", text: 1 }] }, 4]));
    expect(restoreChats("a.pdf")).toEqual([]);
  });
});
