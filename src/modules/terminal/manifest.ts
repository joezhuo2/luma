import { SquareTerminal } from "lucide-react";
import type { ModuleManifest } from "../types";

export default {
  id: "terminal",
  label: "Terminal",
  icon: SquareTerminal,
  description: "Opens Luna Terminal in its own window.",
  desktopOnly: true,
  bottom: true,
  load: async () => ({ default: () => null }),
} satisfies ModuleManifest<"terminal">;
