import { Compass } from "lucide-react";
import type { ModuleManifest } from "../types";

export default {
  id: "jobs",
  label: "The Voyage",
  icon: Compass,
  description: "Job hunt: applications, who owes a reply, call prep and call notes in your vault.",
  phone: false,
  load: () => import("./JobsPage"),
  cards: () => import("./cards"),
} satisfies ModuleManifest<"jobs">;
