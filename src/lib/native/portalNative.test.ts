import { expect, it } from "vitest";
import { KEYMAP } from "../settings/keymap";
import { scanCode } from "./portalNative";

it("names keys by position, so every layout and the number pad work", () => {
  expect(["KeyW", "KeyQ", "NumpadAdd", "NumpadDivide", "Slash", "ArrowUp", "Numpad8"].map(scanCode)).toEqual([0x11, 0x10, 0x4e, 0xe035, 0x35, 0xe048, 0x48]);
  expect(scanCode("Nope")).toBeUndefined();
});

it("knows every default Portal shortcut", () => {
  for (const { defaultKey } of KEYMAP.filter((a) => a.category === "portal")) expect(scanCode(defaultKey.split("+").pop()!)).toBeDefined();
});
