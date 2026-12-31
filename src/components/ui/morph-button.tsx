import type { LucideIcon } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";

interface Props {
  icon: LucideIcon;
  done: LucideIcon;
  label: string;
  doneLabel: string;
  hint?: string;
  disabled?: boolean;
  onPress: () => Promise<boolean>;
}

export function MorphButton({ onPress, ...props }: Props) {
  return <IconButton {...props} variant="ghost" action={onPress} />;
}
