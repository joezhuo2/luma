import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";
import typography from "@tailwindcss/typography";
import palette from "tailwindcss/colors";

function hsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const l = max - d / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return `${(h * 60).toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`;
}

const status = (name: string, shades: Record<string, string>) =>
  Object.fromEntries(Object.entries(shades).map(([step, hex]) => [step, `hsl(var(--${name}-${step}, ${hsl(hex)}) / <alpha-value>)`]));

const scaledSpacing = ({ theme }: { theme: (path: string) => Record<string, string> }) =>
  Object.fromEntries(
    Object.entries(theme("spacing"))
      .filter(([, size]) => size.endsWith("rem") && Number.parseFloat(size) >= 0.5)
      .map(([key, size]) => [key, `calc(${size} * var(--space-scale, 1))`]),
  );

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      backdropBlur: Object.fromEntries(
        Object.entries({ none: 0, sm: 4, DEFAULT: 8, md: 12, lg: 16, xl: 24, "2xl": 40, "3xl": 64 }).map(([k, px]) => [
          k,
          `calc(${px}px * var(--blur-scale, 1))`,
        ]),
      ),
      fontFamily: {
        sans: ["var(--font-sans)", "Inter Variable", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "Cascadia Code", "Consolas", "ui-monospace", "monospace"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        indigo: {
          DEFAULT: "hsl(239 84% 67%)",
          light: "hsl(239 84% 80%)",
          dark: "hsl(239 84% 55%)",
        },
        emerald: {
          ...status("good", palette.emerald),
          DEFAULT: "hsl(var(--good) / <alpha-value>)",
          light: "hsl(var(--good-300, 160 84% 55%) / <alpha-value>)",
          dark: "hsl(var(--good-600, 160 84% 30%) / <alpha-value>)",
        },
        green: status("good", palette.green),
        amber: status("warn", palette.amber),
        yellow: status("warn", palette.yellow),
        orange: status("high", palette.orange),
        red: status("bad", palette.red),
        rose: status("bad", palette.rose),
        sky: status("info", palette.sky),
        blue: status("info", palette.blue),
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      padding: scaledSpacing,
      margin: scaledSpacing,
      gap: scaledSpacing,
      space: scaledSpacing,
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xl: "calc(0.75rem * var(--radius-scale, 1))",
        "2xl": "calc(1rem * var(--radius-scale, 1))",
        "3xl": "calc(1.5rem * var(--radius-scale, 1))",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        shimmer: {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        shimmer: "shimmer 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [tailwindcssAnimate, typography],
} satisfies Config;
