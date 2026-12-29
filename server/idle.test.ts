import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEAVE_MS, REST_HEADER, createIdle } from "./idle";

const collect = vi.fn();
const leave = vi.fn();
let idle: ReturnType<typeof createIdle>;

function request(resting: boolean, url = "/api/data/query") {
  let close = () => undefined as void;
  idle({ url, headers: resting ? { [REST_HEADER]: "1" } : {} }, { on: ((_: string, fn: () => void) => (close = fn)) as never });
  return () => close();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  idle = createIdle({ collect, leave });
});
afterEach(() => vi.useRealTimers());

describe("idle luna-api", () => {
  it("leaves a while after the last request of a resting window", () => {
    request(true)();
    vi.advanceTimersByTime(LEAVE_MS - 1);
    expect([collect.mock.calls.length, leave.mock.calls.length]).toEqual([1, 0]);
    vi.advanceTimersByTime(1);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("stays while the window is in use or a request is still open", () => {
    request(true)();
    request(false)();
    vi.advanceTimersByTime(LEAVE_MS * 3);
    const open = request(false);
    request(true)();
    vi.advanceTimersByTime(LEAVE_MS * 3);
    open();
    expect(leave).not.toHaveBeenCalled();
  });

  it("stays while a sign-in may still come back", () => {
    request(false, "/api/mail/auth/start?provider=google")();
    request(true)();
    vi.advanceTimersByTime(LEAVE_MS * 2);
    expect(leave).not.toHaveBeenCalled();
  });
});
