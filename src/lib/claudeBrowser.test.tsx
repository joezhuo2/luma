import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { BrowserAsk } from "@/components/BrowserAsk";
import { browserActs, browserDesk, decideBrowser, type BrowserAnswer, type BrowserInput } from "./claudeBrowser";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./platform", () => ({ isDesktop: () => true }));

const CLICK = { action: "left_click", coordinate: [1, 2] };
const PAGE = { url: "https://example.com" };
const event = (id: string, tool: string, input: BrowserInput, always = false) => ({ type: "browser" as const, id, tool, input, always });
const live = () => true;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));

beforeEach(() => {
  browserDesk._reset();
  invoke.mockReset().mockResolvedValue(true);
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows NT 10.0");
});

it("knows reading from acting", () => {
  for (const [tool, input] of [["navigate", PAGE], ["navigate", { url: "example.com" }], ["read_page", {}], ["computer", { action: "screenshot" }]] as const) expect(browserActs(tool, input)).toBe(false);
  for (const [tool, input] of [["computer", CLICK], ["computer", {}], ["form_input", {}], ["file_upload", {}], ["browser_batch", {}], ["something_new", {}], ["navigate", { url: "javascript:alert(1)" }]] as const) expect(browserActs(tool, input)).toBe(true);
});

it("asks once to read, and again before each action", async () => {
  const ask = vi.fn(async () => true);
  const go = (tool: string, input: BrowserInput, chat = "a") => decideBrowser(chat, tool, input, false, ask, live);
  await go("navigate", PAGE);
  await go("read_page", {});
  expect(ask).toHaveBeenCalledTimes(1);
  await go("computer", CLICK);
  await go("form_input", { value: "Ann" });
  expect(ask).toHaveBeenCalledTimes(3);
  await go("read_page", {}, "b");
  expect(ask).toHaveBeenCalledTimes(4);
});

it("never asks when it is always allowed, and opens Chrome", async () => {
  const ask = vi.fn();
  expect(await decideBrowser("a", "computer", CLICK, true, ask, live)).toEqual({ allow: true });
  expect(ask).not.toHaveBeenCalled();
  expect(invoke).toHaveBeenCalledWith("open_chrome");
});

it("shows the request, and opens Chrome only after Allow", async () => {
  const reply = vi.fn<(id: string, a: BrowserAnswer) => Promise<void>>(async () => undefined);
  const run = browserDesk.run("a");
  render(<BrowserAsk chat="a" />);
  run.event(event("1", "navigate", PAGE), reply);
  await settle();
  expect(screen.getByText("url: https://example.com")).toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Allow" }));
  await settle();
  expect(reply).toHaveBeenCalledWith("1", { allow: true });
  run.event(event("2", "computer", CLICK), reply);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Deny" }));
  await settle();
  expect(reply.mock.calls[1]![1]).toMatchObject({ allow: false });
  expect(screen.queryByRole("button")).toBeNull();
});

it("does not allow a request that nobody answered", async () => {
  const reply = vi.fn(async () => undefined);
  render(<BrowserAsk chat="a" />);
  const first = browserDesk.run("a");
  first.event(event("1", "navigate", PAGE), reply);
  await settle();
  act(() => first.event({ type: "browser_end", id: "1" }, reply));
  await settle();
  first.event(event("2", "navigate", PAGE), reply);
  await settle();
  act(() => first.end());
  await settle();
  expect(screen.queryByRole("button")).toBeNull();
  browserDesk.answer("1", true);
  browserDesk.answer("2", true);
  await settle();
  expect(reply).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
  const ask = vi.fn(async () => false);
  await decideBrowser("a", "read_page", {}, false, ask, live);
  expect(ask).toHaveBeenCalled();
});

it.each([true, false])("never opens Chrome for a request queued before Stop (always: %s)", async (always) => {
  const reply = vi.fn(async () => undefined);
  let opened = (_: boolean) => undefined as void;
  invoke.mockImplementation(() => new Promise<boolean>((resolve) => (opened = resolve)));
  const run = browserDesk.run("a");
  run.event(event("1", "navigate", PAGE, true), reply);
  await settle();
  expect(invoke).toHaveBeenCalledTimes(1);
  run.event(event("2", "computer", CLICK, always), reply);
  run.event(event("3", "read_page", {}, always), reply);
  run.end();
  opened(true);
  await settle();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(reply).not.toHaveBeenCalled();
});

it("does not open Chrome when Stop comes in the same moment as the request", async () => {
  const run = browserDesk.run("a");
  run.event(event("1", "navigate", PAGE, true), vi.fn());
  await Promise.resolve();
  await Promise.resolve();
  run.end();
  await settle();
  expect(invoke).not.toHaveBeenCalled();
});

it("offers the browser for one run: reading is allowed, each action still asks, and the next run starts over", async () => {
  render(<BrowserAsk chat="a" />);
  let offered: Promise<boolean> = Promise.resolve(false);
  act(() => void (offered = browserDesk.offer("a", "Apply needs the browser", "", new AbortController().signal)));
  fireEvent.click(screen.getByRole("button", { name: "Allow this time" }));
  expect(await offered).toBe(true);
  const reply = vi.fn(async () => undefined);
  const run = browserDesk.run("a", true);
  run.event(event("1", "navigate", PAGE), reply);
  await settle();
  expect(reply).toHaveBeenCalledWith("1", { allow: true });
  run.event(event("2", "computer", CLICK), reply);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Allow" }));
  await settle();
  expect(reply).toHaveBeenCalledTimes(2);
  act(() => run.end());
  browserDesk.run("a").event(event("3", "navigate", PAGE), reply);
  await settle();
  expect(screen.getByRole("button", { name: "Allow" })).toBeInTheDocument();
});

it("takes Not now, Stop and an earlier Stop as a no to the offer", async () => {
  render(<BrowserAsk chat="a" />);
  const ctl = new AbortController();
  const offer = () => {
    let answer: Promise<boolean> = Promise.resolve(true);
    act(() => void (answer = browserDesk.offer("a", "Apply needs the browser", "", ctl.signal)));
    return answer;
  };
  const first = offer();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(await first).toBe(false);
  const second = offer();
  act(() => ctl.abort());
  expect(await second).toBe(false);
  expect(await offer()).toBe(false);
  expect(screen.queryByRole("button")).toBeNull();
});

it("says what to do when Chrome or its extension is missing, and tries once in an answer", async () => {
  render(<BrowserAsk chat="a" />);
  invoke.mockResolvedValue(false);
  const answer = await act(() => decideBrowser("a", "navigate", PAGE, true, vi.fn(), live));
  expect(answer.allow).toBe(false);
  expect(answer.message).toContain("Claude extension is installed");
  expect(screen.getByRole("alert")).toHaveTextContent("signed in to the same account");
  await act(() => decideBrowser("a", "navigate", PAGE, true, vi.fn(), live));
  expect(invoke).toHaveBeenCalledTimes(1);
  act(() => browserDesk.clear("a"));
  invoke.mockRejectedValue(new Error("not found"));
  expect((await act(() => decideBrowser("a", "navigate", PAGE, true, vi.fn(), live))).message).toContain("Install Google Chrome");
});
