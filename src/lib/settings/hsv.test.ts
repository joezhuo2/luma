import { describe, expect, it } from "vitest";
import { hexToHsv, hsvToHex, toHsv } from "./hsv";

describe("hsv", () => {
  it("converts primaries both ways", () => {
    expect(hsvToHex({ h: 0, s: 1, v: 1 })).toBe("#ff0000");
    expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe("#00ff00");
    expect(hsvToHex({ h: 240, s: 1, v: 1 })).toBe("#0000ff");
    expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe("#ff0000");
    expect(hsvToHex({ h: 77, s: 0, v: 0.5 })).toBe("#808080");
    expect(hexToHsv("#0000ff")).toEqual({ h: 240, s: 1, v: 1 });
    expect(hexToHsv("#000000")).toEqual({ h: 0, s: 0, v: 0 });
  });

  it("round-trips every hex it is given", () => {
    for (const hex of ["#a5e9fb", "#6366f1", "#123456", "#ffffff", "#fe01ab", "#445566"]) {
      expect(hsvToHex(hexToHsv(hex)!)).toBe(hex);
    }
  });

  it("parses hsl() and rejects junk", () => {
    expect(hsvToHex(toHsv("hsl(0 100% 50%)")!)).toBe("#ff0000");
    expect(hsvToHex(toHsv("hsl(120 100% 25%)")!)).toBe("#008000");
    expect(hsvToHex(toHsv("hsl(200, 80%, 50%)")!)).toBe(hsvToHex(toHsv("hsl(200 80% 50%)")!));
    expect(toHsv("#ABCDEF")).toEqual(hexToHsv("#abcdef"));
    expect(toHsv("red")).toBeNull();
    expect(toHsv("#abc")).toBeNull();
  });
});
