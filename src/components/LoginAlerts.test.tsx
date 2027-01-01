import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  errors: [] as { accountId: string; account: string; message: string; expired?: boolean }[],
  expired: undefined as string[] | undefined,
  toast: vi.fn(),
  accounts: [{ id: "a1", provider: "google", email: "me@example.com" }],
}));

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/hooks/useMail", () => ({
  useMailStatus: () => ({ data: { accounts: h.accounts } }),
  useMailDigest: () => ({ data: { errors: h.errors } }),
}));
vi.mock("@/hooks/useGoogleCalendar", () => ({ calendarEverConnected: () => true, useCalendarStatus: () => ({ data: { expired: h.expired } }) }));
vi.mock("@/lib/native/platform", () => ({ isDesktop: () => false, usesSidecar: () => false }));

const { notifySettings } = await import("@/lib/settings/notifySettings");
const { default: LoginAlerts } = await import("./LoginAlerts");
const onOpen = vi.fn();
const HOUR = 3_600_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T10:00:00"));
  localStorage.clear();
  notifySettings._reset();
  h.errors = [{ accountId: "a1", account: "me@example.com", message: "signed out", expired: true }];
  h.expired = undefined;
  h.toast.mockReset();
  onOpen.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("LoginAlerts", () => {
  it("says once a day that a mail login expired and opens The Courier", () => {
    const view = render(<LoginAlerts onOpen={onOpen} />);
    act(() => void vi.advanceTimersByTime(3 * HOUR));
    view.unmount();
    render(<LoginAlerts onOpen={onOpen} />);
    expect(h.toast).toHaveBeenCalledTimes(1);
    expect(h.toast.mock.calls[0][0]).toBe("me@example.com is signed out");
    h.toast.mock.calls[0][1].action.onClick();
    expect(onOpen).toHaveBeenCalledWith("mail");
    act(() => void vi.advanceTimersByTime(24 * HOUR));
    expect(h.toast).toHaveBeenCalledTimes(2);
  });

  it("says it once a day also when the storage is full", () => {
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    render(<LoginAlerts onOpen={onOpen} />);
    act(() => void vi.advanceTimersByTime(3 * HOUR));
    full.mockRestore();
    act(() => void vi.advanceTimersByTime(HOUR));
    expect(h.toast).toHaveBeenCalledTimes(1);
  });

  it("opens The Horizon for a calendar login", () => {
    h.errors = [];
    h.expired = ["work@example.com"];
    render(<LoginAlerts onOpen={onOpen} />);
    h.toast.mock.calls[0][1].action.onClick();
    expect(onOpen).toHaveBeenCalledWith("calendar");
  });

  it("stays quiet for a network failure and with the switch off", () => {
    h.errors = [{ accountId: "a1", account: "me@example.com", message: "offline" }];
    render(<LoginAlerts onOpen={onOpen} />).unmount();
    h.expired = ["work@example.com"];
    notifySettings.setFlag("loginAlerts", false);
    render(<LoginAlerts onOpen={onOpen} />);
    expect(h.toast).not.toHaveBeenCalled();
  });

  it("waits for Do Not Disturb to end", () => {
    notifySettings.setFlag("doNotDisturb", true);
    render(<LoginAlerts onOpen={onOpen} />);
    expect(h.toast).not.toHaveBeenCalled();
    act(() => notifySettings.setFlag("doNotDisturb", false));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(h.toast).toHaveBeenCalledTimes(1);
  });
});
