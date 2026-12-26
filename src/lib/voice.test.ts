import { describe, expect, it } from "vitest";
import { cleanTranscript, isSilent } from "./voice";

describe("voice", () => {
  it("drops the marks written for noise", () => expect(cleanTranscript(" [BLANK_AUDIO] gym  (wind) done *cough* ")).toBe("gym done"));
  it("knows silence", () => {
    expect(isSilent(new Float32Array(100))).toBe(true);
    expect(isSilent(new Float32Array([0, 0.2]))).toBe(false);
  });
});
