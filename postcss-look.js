const TEXT = "--text-scale";
const LENGTH = /^(\d*\.?\d+)(px|rem)$/;
const TIME = /(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g;
const px = (match) => Number(match[1]) * (match[2] === "rem" ? 16 : 1);

export function scaleValue(prop, value) {
  if (value.includes("-scale")) return value;
  const length = LENGTH.exec(value.trim());
  if (prop === "font-size" || prop === "line-height") {
    if (!length || px(length) === 0) return value;
    const name = prop === "font-size" && px(length) < 12 ? `${TEXT}-small` : TEXT;
    return `calc(${value} * var(${name}, 1))`;
  }
  if (prop === "border-radius") {
    return length && px(length) >= 9 && px(length) <= 24 ? `calc(${value} * var(--radius-scale, 1))` : value;
  }
  if (/^(transition|animation)(-duration|-delay)?$/.test(prop)) {
    if (/\binfinite\b/.test(value)) return value;
    return value.replace(TIME, (time, n, unit) => (Number(n) * (unit === "s" ? 1000 : 1) < 1 ? time : `calc(${time} * var(--motion-scale, 1))`));
  }
  return value;
}

export default function look() {
  return {
    postcssPlugin: "luna-look",
    OnceExit(root) {
      if (root.source?.input.file?.includes("node_modules")) return;
      root.walkDecls(/^(font-size|line-height|border-radius|transition(-duration|-delay)?|animation(-duration|-delay)?)$/, (decl) => {
        decl.value = scaleValue(decl.prop, decl.value);
      });
    },
  };
}
look.postcss = true;
