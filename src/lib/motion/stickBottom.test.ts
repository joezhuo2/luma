import { describe, expect, it } from "vitest";
import { stickBottom } from "./stickBottom";

function box(scrollHeight: number, clientHeight = 100) {
  let top = 0;
  return {
    scrollHeight,
    clientHeight,
    get scrollTop() {
      return top;
    },
    set scrollTop(v: number) {
      top = Math.max(0, Math.min(v, this.scrollHeight - this.clientHeight));
    },
  };
}

describe("stickBottom", () => {
  it("follows new content until the user scrolls up, even a few pixels", () => {
    const stick = stickBottom();
    const el = box(500);
    stick.follow(el);
    expect(el.scrollTop).toBe(400);

    el.scrollTop = 392;
    stick.scrolled(el);
    el.scrollHeight = 600;
    stick.follow(el);
    expect(el.scrollTop).toBe(392);
  });

  it("follows again once the user scrolls back down near the bottom", () => {
    const stick = stickBottom();
    const el = box(500);
    stick.follow(el);
    el.scrollTop = 200;
    stick.scrolled(el);
    el.scrollTop = 350;
    stick.scrolled(el);
    el.scrollHeight = 600;
    stick.follow(el);
    expect(el.scrollTop).toBe(500);
  });

  it("keeps following when content shrinks under it, and after reset", () => {
    const stick = stickBottom();
    const el = box(500);
    stick.follow(el);
    el.scrollHeight = 450;
    el.scrollTop = 400;
    stick.scrolled(el);
    el.scrollHeight = 700;
    stick.follow(el);
    expect(el.scrollTop).toBe(600);

    el.scrollTop = 100;
    stick.scrolled(el);
    stick.reset();
    stick.follow(el);
    expect(el.scrollTop).toBe(600);
  });
});
