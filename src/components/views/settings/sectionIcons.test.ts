import { expect, it } from "vitest";
import { SETTINGS_SECTIONS } from "@/lib/settings/settingsSections";
import { SECTION_ICONS } from "./sectionIcons";

it("has an icon for every Settings section", () => {
  expect(SETTINGS_SECTIONS.map((s) => s.id).filter((id) => !SECTION_ICONS[id])).toEqual([]);
});
