import { forwardRef, type ComponentProps } from "react";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton, type IconButtonProps } from "@/components/ui/icon-button";
import { useHarness } from "@/hooks/useHarness";

function useTipColors(): [string, string] {
  const [a, , c] = useHarness().theme.colors;
  return [a, c];
}

/**
 * A GlassTip in the user's Nebula palette. The card renders into <body>,
 * outside the page root that carries the --nebula-* variables, so the
 * colours are read from the theme and passed in directly.
 */
export default function NebulaTip(props: Omit<ComponentProps<typeof GlassTip>, "colors" | "tone">) {
  return <GlassTip {...props} colors={useTipColors()} />;
}

export const NebulaIconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function NebulaIconButton(props, ref) {
  return <IconButton ref={ref} {...props} colors={useTipColors()} />;
});
