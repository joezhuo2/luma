import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toHsv } from "./hsv";
import { COLOUR_THEMES, NO_COLOURS, colourTheme, coloursOf } from "./palette";
import { DEFAULT_LOOK, LOOK_KEY, contrast, currentPalette, hslToken, installLook, look, lookCss, lookFor, lookVars, motionRate, parseLook, readableAccent, transitionsOff } from "./look";
import { scaleValue } from "../../../postcss-look.js";

const styles = () => document.getElementById("luna-look")?.textContent ?? "";

beforeEach(() => {
  localStorage.clear();
  look._reset();
});
afterEach(() => {
  localStorage.clear();
  look._reset();
});

describe("defaults", () => {
  it("add no styles at all", () => {
    expect(look.getState()).toEqual({ app: DEFAULT_LOOK, sections: {} });
    expect(lookCss(null)).toBe("");
    expect(lookCss("tasks")).toBe("");
    expect(motionRate()).toBe(1);
  });

  it("equal today's values", () => {
    expect(lookVars(DEFAULT_LOOK)).toEqual({
      "--radius": "0.75rem",
      "--radius-scale": "1",
      "--space-scale": "1",
      "--text-scale": "1",
      "--text-scale-small": "1",
      "--card-scale": "1",
      "--motion-scale": "1",
      "--blur-scale": "calc(var(--perf-blur, 1) * 1)",
      "--glass-solid": "0",
    });
  });
});

describe("saved data", () => {
  it.each(["{broken", "null", "[]", '"text"', '{"app":7,"sections":[1]}', '{"app":null,"sections":null}'])("falls back to the defaults for %s", (raw) => {
    expect(parseLook(raw)).toEqual({ app: DEFAULT_LOOK, sections: {} });
  });

  it("drops bad fields and keeps numbers in range", () => {
    const state = parseLook(JSON.stringify({ app: { accent: "red", radius: 900, glass: -5, spacing: "huge", text: "big", motion: "off" }, sections: { tasks: { text: 400, spacing: "toString" }, mail: { radius: null } } }));
    expect(state.app).toEqual({ ...DEFAULT_LOOK, radius: 20, glass: 0 });
    expect(state.sections).toEqual({ tasks: { text: 125 } });
  });
});

describe("per section", () => {
  it("overrides only what was changed and follows the app for the rest", () => {
    look.set(null, { spacing: "roomy" });
    look.set("tasks", { radius: 4 });
    look.set(null, { text: 110 });
    expect(lookFor("tasks")).toEqual({ ...DEFAULT_LOOK, spacing: "roomy", radius: 4, text: 110 });
    expect(lookFor("mail").radius).toBe(12);
    look.clear("tasks", "radius");
    expect(look.getState().sections).toEqual({});
    expect(JSON.parse(localStorage.getItem(LOOK_KEY)!).app.text).toBe(110);
  });

  it("puts the app look on the page and the open section's look on its content", () => {
    installLook();
    look.set("tasks", { radius: 4 });
    expect(styles()).toBe("");
    look.setSection("tasks");
    const [app, page] = styles().split("\n");
    expect(app).toContain(":root:root,");
    expect(app).toContain("--radius: 0.75rem");
    document.body.innerHTML = `<div id="root"><section data-toasts></section><div data-app-look><aside data-app-look><b data-in-nav><i data-in-nav></i></b></aside><main></main><div data-task-form></div></div></div><div data-popup></div>`;
    const selectorOf = (rule: string) => rule.slice(0, rule.indexOf(" {"));
    for (const at of ["[data-toasts]", "main", "[data-task-form]", "[data-popup]"]) expect(document.querySelector(at)!.matches(selectorOf(page))).toBe(true);
    for (const at of ["aside", "#root > [data-app-look]"]) {
      expect(document.querySelector(at)!.matches(selectorOf(page))).toBe(false);
      expect(document.querySelector(at)!.matches(selectorOf(app))).toBe(true);
    }
    for (const el of document.querySelectorAll("[data-in-nav]")) expect(el.matches(selectorOf(page))).toBe(false);
    document.body.innerHTML = "";
    expect(page).toContain("--radius: 0.25rem");
    look.setSection("mail");
    expect(styles()).toBe("");
  });

  it("can turn animation off for one section, or on where the app has it off", () => {
    look.set("tasks", { motion: "off" });
    look.set("mail", { motion: "fast" });
    look.setSection("tasks");
    expect(transitionsOff(false)).toBe(true);
    look.setSection("mail");
    expect(transitionsOff(true)).toBe(false);
    expect(motionRate()).toBeCloseTo(1 / 0.6);
    look.setSection("home");
    expect(transitionsOff(true)).toBe(true);
    expect(transitionsOff(false)).toBe(false);
  });
});

describe("readable at every setting", () => {
  it.each(["#000000", "#0000ff", "#7f1d1d", "#14532d", "#ffffff", "#facc15"])("keeps accent %s readable as text on a card and under dark button text", (hex) => {
    const accent = readableAccent(hex);
    expect(contrast(accent, [29, 40, 58])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(accent, [15, 23, 41])).toBeGreaterThanOrEqual(4.5);
  });

  it("makes cards more solid as the blur goes away", () => {
    expect(lookVars({ ...DEFAULT_LOOK, glass: 0 })["--glass-solid"]).toBe("0.92");
    expect(lookVars({ ...DEFAULT_LOOK, glass: 50 })["--glass-solid"]).toBe("0.46");
    expect(lookVars({ ...DEFAULT_LOOK, glass: 150 })["--glass-solid"]).toBe("0");
  });

  it("lets fixed-height cards grow with the text or the spacing, and never shrink", () => {
    const scale = (patch: object) => lookVars({ ...DEFAULT_LOOK, ...patch })["--card-scale"];
    expect(scale({ text: 125 })).toBe("1.25");
    expect(scale({ text: 125, spacing: "roomy" })).toBe("1.25");
    expect(scale({ spacing: "roomy" })).toBe("1.2");
    expect(scale({ text: 90, spacing: "compact" })).toBe("1");
  });

  it("never shrinks small text", () => {
    expect(scaleValue("font-size", "11px")).toContain("--text-scale-small");
    expect(lookVars({ ...DEFAULT_LOOK, text: 90 })["--text-scale-small"]).toBe("1");
  });
});

describe("the CSS step", () => {
  it("scales sizes and one-off animations, and leaves relative sizes and endless loops alone", () => {
    expect(scaleValue("font-size", "0.875rem")).toBe("calc(0.875rem * var(--text-scale, 1))");
    expect(scaleValue("font-size", "0.8em")).toBe("0.8em");
    expect(scaleValue("line-height", "1.5")).toBe("1.5");
    expect(scaleValue("border-radius", "999px")).toBe("999px");
    expect(scaleValue("transition", "opacity 160ms ease-out, visibility 0s linear 160ms")).toBe(
      "opacity calc(160ms * var(--motion-scale, 1)) ease-out, visibility 0s linear calc(160ms * var(--motion-scale, 1))",
    );
    expect(scaleValue("animation", "spin 4s linear infinite")).toBe("spin 4s linear infinite");
    expect(scaleValue("transition-duration", "0.01ms")).toBe("0.01ms");
  });

  it("gives charts, swatches, status colours and fonts from one theme", () => {
    const ember = COLOUR_THEMES.find((t) => t.id === "ember")!.colours;
    look.setColours(null, ember);
    look.set(null, { font: "Georgia", mono: "Consolas" });
    expect(colourTheme(coloursOf(look.getState().app))).toBe("ember");
    const vars = lookVars(look.getState().app);
    expect(vars["--chart-1"]).toBe(hslToken([226, 102, 47]));
    expect(vars["--destructive"]).toBe(vars["--bad"]);
    expect(vars["--bad-400"]).toBeDefined();
    expect(vars["--high"]).toBeDefined();
    expect(vars["--font-sans"]).toBe('"Georgia"');
    expect(parseFloat(vars["--background"].split(" ")[2])).toBeLessThanOrEqual(14);
    expect(currentPalette()).toHaveLength(8);
    expect(currentPalette().every((c) => toHsv(c))).toBe(true);
    look._reset();
    expect(colourTheme(coloursOf(look.getState().app))).toBe("ember");
    look.setColours(null, NO_COLOURS);
    expect(lookVars(look.getState().app)["--chart-1"]).toBeUndefined();
  });

  it("lets a section have its own colour theme and drop it again", () => {
    look.set("tasks", { radius: 4 });
    look.setColours("tasks", COLOUR_THEMES.find((t) => t.id === "clear")!.colours);
    expect(look.getState().sections.tasks).toMatchObject({ radius: 4, good: "#3a95e8" });
    expect("accent" in look.getState().sections.tasks).toBe(false);
    look.setColours("tasks", NO_COLOURS);
    expect(look.getState().sections.tasks).toEqual({ radius: 4 });
  });

  it("refuses saved colours and fonts that could break the page", () => {
    const { app } = parseLook(JSON.stringify({ app: { palette: ["#ffffff"], good: "green", surface: "#12", font: 'x"; } body { display: none', mono: 5 } }));
    expect(app).toMatchObject({ palette: null, good: null, surface: null, font: null, mono: null });
  });
});
