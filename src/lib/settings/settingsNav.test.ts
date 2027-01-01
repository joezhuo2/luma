import { describe, expect, it } from "vitest";
import { KEYMAP_GROUP_SECTIONS, SETTINGS_SECTIONS, buildSettingsNav } from "@/lib/settings/settingsSections";

describe("buildSettingsNav", () => {
  it("keeps every section in order on desktop with all modules", () => {
    const nav = buildSettingsNav({ desktop: true, has: () => true });
    expect(nav.map((e) => e.id)).toEqual(SETTINGS_SECTIONS.map((e) => e.id));
    expect(nav.find((e) => e.id === "keymap")?.children.map((c) => c.id)).toEqual(KEYMAP_GROUP_SECTIONS.map((e) => e.id));
    expect(nav.find((e) => e.id === "keymap")?.children[0].title).toBe("General");
  });

  it("drops desktop-only sections on the web", () => {
    const ids = buildSettingsNav({ desktop: false, has: () => true }).map((e) => e.id);
    expect(ids).not.toContain("startup");
    expect(ids).not.toContain("taskbar");
  });

  it("drops sections and sub sections whose module is uninstalled", () => {
    const nav = buildSettingsNav({ desktop: true, has: (m) => m !== "tasks" && m !== "orbit" && m !== "observatory" });
    expect(nav.map((e) => e.id)).not.toContain("engine");
    const children = nav.find((e) => e.id === "keymap")!.children.map((c) => c.id);
    expect(children).not.toContain("keymap#engine");
    expect(children).not.toContain("keymap#orbit");
    expect(children).toContain("keymap#general");
  });

  it("keeps Vault while either of its modules is installed", () => {
    const ids = (has: (m: string) => boolean) => buildSettingsNav({ desktop: true, has }).map((e) => e.id);
    expect(ids((m) => m === "observatory")).toContain("vault");
    expect(ids((m) => m !== "archive" && m !== "observatory")).not.toContain("vault");
  });
});
