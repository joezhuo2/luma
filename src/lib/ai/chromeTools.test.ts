import { expect, it } from "vitest";
import { browserTabs, browserTool, CHROME_TOOLS, chromeTabs, VELA, VELA_TOOLS } from "./chromeTools";

const list = (url: string) => `\n\nTab Context:\n- Executed on tabId: 7\n- Available tabs:\n  • tabId 7: "A" (${JSON.stringify(url)})`;
const text = (...texts: string[]) => texts.map((t) => ({ type: "text", text: t }));

function setup() {
  const tabs = chromeTabs();
  let n = 0;
  const result = (content: unknown, is_error = false) => {
    const id = `t${n++}`;
    tabs.seeRaw(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: `${CHROME_TOOLS}computer` }] } }));
    tabs.seeRaw(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } }));
    return tabs.site("computer", { tabId: 7 });
  };
  expect(result(text("ok", list("https://www.linkedin.com/feed")))).toBe("www.linkedin.com");
  return result;
}

it("reads the tab list when a hint or a reminder follows it", () => {
  const result = setup();
  expect(result(text("ok", `${list("https://bank.example")}\n- Hint: Try\n  • tabId 7: "A" ("https://www.linkedin.com")`))).toBe("bank.example");
  expect(result(text("ok", list("https://shop.example"), "<system-reminder>Use browser_batch</system-reminder>"))).toBe("shop.example");
});

it.each([
  ["a failed batch", "[navigate] ok\n\nThe click failed", true],
  ["a failed batch in blocks", text("[navigate] ok\n\nThe click failed"), true],
  ["a tab list in another form", text("ok", `${list("https://bank.example")}\n- Other: x`), false],
  ["no content", undefined, false],
])("forgets the old site after %s", (_name, content, isError) => {
  expect(setup()(content, isError)).toBe("not known");
});

it("knows the site of each Vela session from the line Vela writes above the page", () => {
  const tabs = browserTabs();
  const call = (id: string, session: string, text: string) => {
    tabs.seeRaw(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: `${VELA_TOOLS}open`, input: { session } }] } }));
    tabs.seeRaw(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] } }));
    return tabs.site(`${VELA}act`, { session });
  };
  expect(call("1", "a", "Jobs | https://good.example | https://bank.example/x (screen 1 of 4)\n<page-1a>\nT | https://good.example\n<page-1a>")).toBe("bank.example");
  expect(call("2", "b", "1. clicked Next\nShop | https://shop.example/\n<page-1a>\nhi")).toBe("shop.example");
  expect(call("3", "a", "Changes:\n<page-1a>\n+ hi")).toBe("bank.example");
  expect(tabs.site(`${VELA}act`, { session: "c" })).toBe("");
  expect([`${CHROME_TOOLS}find`, `${VELA_TOOLS}act`, "Bash"].map(browserTool)).toEqual(["find", "vela:act", null]);
});
