import { beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ desktop: true, outside: vi.fn(async () => true), toast: Object.assign(vi.fn(() => 1), { success: vi.fn(() => 2), error: vi.fn(() => 3), loading: vi.fn(() => 4), dismiss: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: fake.toast }));
vi.mock("@/lib/native/platform", () => ({ isDesktop: () => fake.desktop }));
vi.mock("@/lib/app/outside", () => ({ showOutside: fake.outside }));

import { notifySettings } from "@/lib/settings/notifySettings";
import { toast } from "./toast";

beforeEach(() => {
  localStorage.clear();
  notifySettings._reset();
  vi.clearAllMocks();
  fake.desktop = true;
});

it("sends messages to Windows by default, and replaces the running one they end", () => {
  toast.success("Saved", { description: "All of it" });
  expect(fake.outside).toHaveBeenCalledWith("Saved", "All of it");
  const id = toast.loading("Working");
  toast.error("It failed", { id });
  expect(fake.toast.dismiss).toHaveBeenCalledWith(id);
  expect(fake.toast.success).not.toHaveBeenCalled();
  expect(fake.toast.error).not.toHaveBeenCalled();
});

it("keeps what Windows cannot show inside Luna", () => {
  toast("Deleted", { action: { label: "Undo", onClick: () => undefined } });
  toast("Kept", { onAutoClose: () => undefined });
  notifySettings.setFlag("doNotDisturb", true);
  toast.success("Quiet");
  expect(fake.toast).toHaveBeenCalledTimes(2);
  expect(fake.toast.success).toHaveBeenCalledWith("Quiet");
  expect(fake.outside).not.toHaveBeenCalled();
});

it("stays inside Luna when that is the setting, and on the web", () => {
  notifySettings.setShow("luna");
  toast.success("Saved");
  notifySettings.setShow("windows");
  fake.desktop = false;
  toast.success("Saved too");
  expect(fake.toast.success).toHaveBeenCalledTimes(2);
  expect(fake.outside).not.toHaveBeenCalled();
});

it("falls back to Luna when Windows notifications are blocked", async () => {
  fake.outside.mockResolvedValueOnce(false);
  const id = toast.error("It failed", { description: "Try again" });
  await vi.waitFor(() => expect(fake.toast.error).toHaveBeenCalledWith("It failed", { description: "Try again", id }));
});
