import { beforeEach, describe, expect, it, vi } from "vitest";

const mic = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock("./voice", () => ({ record: mic.record, explain: (e: Error) => `Explained: ${e.message}` }));

import { dictate } from "./dictation";

const recording = (text = "hello") => ({ text: Promise.resolve(text), stop: vi.fn(), cancel: vi.fn() });

beforeEach(async () => {
  await dictate("cancel");
  mic.record.mockReset();
});

describe("dictate", () => {
  it("listens, then hands back the text", async () => {
    const r = recording();
    mic.record.mockResolvedValue(r);
    expect(await dictate("start")).toBe("");
    expect(await dictate("stop")).toBe("hello");
    expect(r.stop).toHaveBeenCalledOnce();
    expect(await dictate("stop")).toBe("");
  });

  it("waits for a slow microphone when the key is let go early", async () => {
    let ready = (_: unknown) => {};
    mic.record.mockReturnValue(new Promise((resolve) => (ready = resolve)));
    const started = dictate("start");
    const stopped = dictate("stop");
    ready(recording("late"));
    await started;
    expect(await stopped).toBe("late");
  });

  it("closes the microphone when cancelled, and when started twice", async () => {
    const [a, b] = [recording(), recording()];
    mic.record.mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    await dictate("start");
    await dictate("start");
    await dictate("cancel");
    await Promise.resolve();
    expect([a.cancel.mock.calls.length, b.cancel.mock.calls.length]).toEqual([1, 1]);
  });

  it("explains a blocked microphone", async () => {
    mic.record.mockRejectedValue(new Error("blocked"));
    await expect(dictate("start")).rejects.toThrow("Explained: blocked");
    expect(await dictate("stop")).toBe("");
  });
});
