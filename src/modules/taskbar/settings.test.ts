import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, TASKBAR_ITEMS, carryOver, readConfig, withItem } from "./settings";

const rust = readFileSync("src-taskbar/src/config.rs", "utf8").replace(/\r\n/g, "\n");
const camel = (s: string) => s.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());

function fields(of: string): Record<string, string> {
  const body = rust.split(`impl Default for ${of} {`)[1].split(` ${of} {`)[1].split(/\n {4}\}| \}\n/)[0];
  return Object.fromEntries([...body.matchAll(/(\w+): ((?:\[.*?\]|[^,\n[])+)/g)].map((m) => [camel(m[1]), m[2].trim()]));
}

const value = (text: string): unknown => {
  if (text.startsWith("[")) return [...text.matchAll(/"(\w+)"/g)].map((m) => m[1]);
  if (text.includes("::new()")) return "";
  if (text.endsWith(".into()")) return JSON.parse(text.slice(0, -7)) as unknown;
  if (/^\w+::\w+$/.test(text)) return text.split("::")[1].toLowerCase();
  return JSON.parse(text) as unknown;
};

describe("the taskbar's settings", () => {
  it("match the defaults the taskbar itself uses", () => {
    expect([...rust.split("pub const ITEMS")[1].split(";\n")[0].matchAll(/"(\w+)"/g)].map((m) => m[1])).toEqual([...TASKBAR_ITEMS]);
    const { takeover, pill, pins: _pins, trayHidden: _hidden, style: _style, ...rest } = fields("Config");
    expect([takeover, pill]).toEqual(["Takeover::default()", "Pill::default()"]);
    const read = (of: string) => Object.fromEntries(Object.entries(fields(of)).map(([k, v]) => [k, value(v)]));
    expect({ ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, value(v)])), takeover: read("Takeover"), pill: read("Pill") }).toEqual(DEFAULT_CONFIG);
  });

  it("keep good values and drop damaged ones", () => {
    const c = readConfig({ enabled: true, edge: "left", hide: "always", items: ["clock", "nope", "cpu"], pill: { mail: false, claude: "yes" }, takeover: null, pace: "fast" });
    expect(c).toEqual({ ...DEFAULT_CONFIG, enabled: true, hide: "always", items: ["cpu", "clock"], pill: { ...DEFAULT_CONFIG.pill, mail: false } });
    for (const raw of [null, undefined, [], "x", 3]) expect(readConfig(raw)).toEqual(DEFAULT_CONFIG);
  });

  it("put a ring back in its place", () => {
    const without = withItem(DEFAULT_CONFIG.items, "ram", false);
    expect(without).not.toContain("ram");
    expect(withItem(without, "ram", true)).toEqual(DEFAULT_CONFIG.items);
    expect(withItem([], "clock", true)).toEqual(["clock"]);
  });

  it("carry the island's choices over", () => {
    const c = carryOver({ pill: { ram: false, dgpu: false, orb: false }, sounds: { enabled: false } });
    expect(c.items).toEqual(DEFAULT_CONFIG.items.filter((i) => i !== "ram" && i !== "gpu"));
    expect(c).toMatchObject({ pill: { focus: true, claude: false, stock: true, converter: true }, sounds: false });
    expect(carryOver(null)).toEqual({});
  });
});
