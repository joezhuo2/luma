import { RadioTower } from "lucide-react";
import type { ModuleManifest } from "../types";

export default {
  id: "posts",
  label: "The Signal",
  icon: RadioTower,
  description: "Post studio: X and LinkedIn drafts from your work, a queue, results and lessons.",
  phone: false,
  load: () => import("./PostsPage"),
  cards: () => import("./cards"),
} satisfies ModuleManifest<"posts">;
