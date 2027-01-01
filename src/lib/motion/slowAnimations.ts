import { appActivity } from "@/lib/app/appActivity";
import { startFrameLoop } from "@/lib/motion/frameLoop";
import { perfSettings } from "@/lib/settings/perfSettings";

const FPS: Record<string, number> = {
  "star-border-spin": 30,
  "star-border-rotate": 30,
  "nebula-attention": 30,
  "nebula-fallback-swirl": 30,
  "obsidian-twinkle": 15,
  "obsidian-drift": 15,
  "obsidian-float": 15,
  "obsidian-breathe": 15,
  "atmo-sway": 15,
  "atmo-clouds": 15,
  "atmo-fog": 15,
  "home-twinkle": 15,
  "home-aurora": 15,
  "portal-rotate": 15,
  "home-blink": 10,
};
const TICK_FPS = 30;
const driven = new WeakSet<Animation>();

export const quantize = (now: number, fps: number) => Math.floor((now * fps) / 1000 + 1e-6) * (1000 / fps);

export function tickSlowAnimations(now: number): boolean {
  let found = false;
  const due: [Animation, number][] = [];
  for (const animation of document.getAnimations()) {
    const fps = FPS[(animation as CSSAnimation).animationName];
    if (!fps) continue;
    if (animation.playState === "running") {
      animation.pause();
      driven.add(animation);
    }
    if (!driven.has(animation)) continue;
    found = true;
    const time = quantize(now, fps);
    if (animation.currentTime !== time) due.push([animation, time]);
  }
  for (const [animation, time] of due) animation.currentTime = time;
  return found;
}

export function startSlowAnimations() {
  if (typeof document === "undefined" || !document.getAnimations) return;
  let stop: (() => void) | undefined;
  const halt = () => {
    stop?.();
    stop = undefined;
  };
  const sync = () => {
    if (!appActivity.getState().visible || perfSettings.getState().reduceTransitions) return halt();
    stop ??= startFrameLoop(TICK_FPS, (now) => {
      if (!tickSlowAnimations(now)) halt();
    });
  };
  sync();
  document.addEventListener("animationstart", (e) => {
    if (e.animationName in FPS) sync();
  });
  appActivity.subscribe(sync);
  perfSettings.subscribe(sync);
}
