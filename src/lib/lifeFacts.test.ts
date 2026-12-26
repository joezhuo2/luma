import { describe, expect, it } from "vitest";
import { dayOfNote, plainDay } from "./lifeFacts";

describe("lifeFacts", () => {
  it("reads the day from both daily note names", () => {
    expect(dayOfNote("Daily/2026-12-14.md")).toBe("2026-12-14");
    expect(dayOfNote("Daily/daily-12-4-2026.md")).toBe("2026-12-04");
    expect(dayOfNote("projects/luma.md")).toBeNull();
  });
  it("shows a day without its frontmatter and hidden marks", () => {
    expect(plainDay("---\nmood: 4\n---\n# Monday, December 14, 2026\n\n<!-- luma:start -->\n**Gym** done\n")).toBe("Gym done");
  });
});
