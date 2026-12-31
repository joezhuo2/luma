import { Telescope } from "lucide-react";
import type { ModuleManifest } from "../types";

export default {
  id: "observatory",
  label: "The Observatory",
  icon: Telescope,
  description: "Topics, study queue and spaced repetition.",
  phone: true,
  load: () => import("./ObservatoryPage"),
  cards: () => import("./cards").then((m) => ({ default: m.pinnedTopics() })),
} satisfies ModuleManifest<"observatory">;
