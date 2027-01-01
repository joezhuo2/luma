import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";

const h = vi.hoisted(() => ({
  accounts: [{ id: "acc", provider: "google", email: "me@test" }] as unknown[] | undefined,
  digest: undefined as { items: unknown[] } | undefined,
  refresh: vi.fn(),
  deliver: vi.fn(),
}));

vi.mock("@/hooks/useMail", () => ({
  useMailStatus: () => ({ data: h.accounts ? { accounts: h.accounts } : undefined }),
  useMailDigest: () => ({ data: h.digest }),
  useRefreshMailDigest: () => ({ mutateAsync: h.refresh }),
}));
vi.mock("@/lib/app/notifications", () => ({ deliver: h.deliver }));
vi.mock("@/lib/native/platform", () => ({ usesSidecar: () => false }));

const { mailAutoFetchSettings } = await import("@/lib/settings/mailAutoFetchSettings");
const { default: MailAutoFetch } = await import("./MailAutoFetch");

const mail = (id: string, subject: string) => ({ id, from: "Shop", subject, receivedAt: new Date(2026, 11, 9, 9).toISOString() });
const MIN = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  mailAutoFetchSettings._reset();
  h.accounts = [{ id: "acc", provider: "google", email: "me@test" }];
  h.digest = { items: [mail("a", "Old")] };
  h.refresh.mockReset();
  h.deliver.mockReset();
});

afterEach(() => vi.useRealTimers());

describe("MailAutoFetch", () => {
  it("does nothing while set to 0", async () => {
    render(<MailAutoFetch />);
    await act(() => vi.advanceTimersByTimeAsync(60 * MIN));
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("does nothing without a connected account", async () => {
    mailAutoFetchSettings.setMinutes("5");
    h.accounts = [];
    render(<MailAutoFetch />);
    await act(() => vi.advanceTimersByTimeAsync(10 * MIN));
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("refreshes every N minutes and notifies only for mail not seen before", async () => {
    mailAutoFetchSettings.setMinutes("5");
    h.refresh.mockResolvedValueOnce({ items: [mail("a", "Old")] }).mockResolvedValue({ items: [mail("a", "Old"), mail("b", "New one")] });
    render(<MailAutoFetch />);
    await act(() => vi.advanceTimersByTimeAsync(4 * MIN));
    expect(h.refresh).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(MIN));
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.deliver).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(5 * MIN));
    expect(h.deliver).toHaveBeenCalledWith([{ key: "mail:b", title: "New mail from Shop", body: "New one" }]);
    await act(() => vi.advanceTimersByTimeAsync(5 * MIN));
    expect(h.refresh).toHaveBeenCalledTimes(3);
    expect(h.deliver).toHaveBeenCalledTimes(1);
  });

  it("does not stack refreshes and stays silent on failure", async () => {
    mailAutoFetchSettings.setMinutes("1");
    let fail: (err: Error) => void = () => undefined;
    h.refresh.mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValue({ items: [] });
    render(<MailAutoFetch />);
    await act(() => vi.advanceTimersByTimeAsync(3 * MIN));
    expect(h.refresh).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error("offline")));
    await act(() => vi.advanceTimersByTimeAsync(MIN));
    expect(h.refresh).toHaveBeenCalledTimes(2);
    expect(h.deliver).not.toHaveBeenCalled();
  });
});
