import { afterEach, describe, expect, it, vi } from "vitest";
import { quantize, tickSlowAnimations } from "./slowAnimations";

const fake = (animationName: string, playState: string) => {
  const animation = { animationName, playState, currentTime: 0, pause: vi.fn(() => (animation.playState = "paused")) };
  return animation;
};

describe("slow animations", () => {
  afterEach(() => {
    delete (document as { getAnimations?: unknown }).getAnimations;
  });

  it("holds a time until the next step", () => {
    expect(quantize(999, 12)).toBeCloseTo(916.67, 1);
    expect(quantize(1000, 12)).toBe(1000);
  });

  it("pauses and steps only the listed running animations", () => {
    const text = fake("star-border-spin", "running");
    const ring = fake("shimmer", "running");
    const ended = fake("star-border-rotate", "finished");
    (document as { getAnimations?: unknown }).getAnimations = () => [text, ring, ended];

    tickSlowAnimations(1000);
    expect(text.pause).toHaveBeenCalledOnce();
    expect(text.currentTime).toBeCloseTo(1000);
    expect(ring.pause).not.toHaveBeenCalled();
    expect(ended.currentTime).toBe(0);

    tickSlowAnimations(1020);
    expect(text.currentTime).toBeCloseTo(1000);
    tickSlowAnimations(1060);
    expect(text.currentTime).toBeCloseTo(1033.33, 1);
    expect(text.pause).toHaveBeenCalledOnce();
  });

  it("reports whether any listed animation is left, so the loop can stop", () => {
    const doc = document as { getAnimations?: unknown };
    doc.getAnimations = () => [fake("shimmer", "running")];
    expect(tickSlowAnimations(1000)).toBe(false);
    doc.getAnimations = () => [fake("star-border-rotate", "running")];
    expect(tickSlowAnimations(1000)).toBe(true);
  });
});
