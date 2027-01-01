import { afterEach, describe, expect, it } from "vitest";
import { motionValue } from "framer-motion";
import { look } from "./look";
import { installMotionSpeed } from "./lookMotion";

const speedOf = () => {
  const controls = { speed: 1, stop: () => undefined };
  void motionValue(0).start(() => controls as never);
  return controls.speed;
};

afterEach(() => {
  localStorage.clear();
  look._reset();
});

describe("animation speed in framer-motion", () => {
  it("leaves animations alone by default and speeds them up or slows them down", () => {
    installMotionSpeed();
    expect(speedOf()).toBe(1);
    look.set(null, { motion: "fast" });
    expect(speedOf()).toBeCloseTo(1 / 0.6);
    look.set(null, { motion: "slow" });
    expect(speedOf()).toBeCloseTo(1 / 1.6);
  });
});
