import { Mail } from "lucide-react";
import type { ModuleManifest } from "../types";

export default {
  id: "mail",
  label: "The Courier",
  icon: Mail,
  description: "Bills, subscriptions, orders and security alerts from Gmail and Outlook.",
  load: () => import("./MailPage"),
  cards: () => import("./cards"),
} satisfies ModuleManifest<"mail">;
