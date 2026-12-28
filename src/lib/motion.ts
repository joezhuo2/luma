export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;

const MORPH_MS = 300;
export const morphed = () => new Promise((resolve) => window.setTimeout(resolve, MORPH_MS));

export const modalMotion = {
  initial: { opacity: 0, scale: 0.95, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } },
  exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.15, ease: EASE_OUT } },
  style: { willChange: "transform, opacity" },
};
