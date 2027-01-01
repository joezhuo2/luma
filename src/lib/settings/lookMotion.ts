import { MotionValue } from "framer-motion";
import { motionRate } from "@/lib/settings/look";

type Start = MotionValue["start"];

let installed = false;

export function installMotionSpeed() {
  if (installed) return;
  installed = true;
  const start = MotionValue.prototype.start;
  MotionValue.prototype.start = function (this: MotionValue, startAnimation: Parameters<Start>[0]) {
    const done = start.call(this, startAnimation);
    const rate = motionRate();
    if (rate !== 1 && this.animation) this.animation.speed = rate;
    return done;
  };
}
