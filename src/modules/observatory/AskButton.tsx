import { MessageCircleQuestion } from "lucide-react";
import { isDesktop } from "@/lib/native/platform";
import { IconButton } from "@/components/ui/icon-button";
import { useObservatoryAi, useObservatorySettings } from "./settings";

export const useCanAsk = (flag: "aiAskAll" | "aiAskCourse") => {
  const ai = useObservatoryAi();
  const on = useObservatorySettings()[flag];
  return !!ai && on && isDesktop();
};

export function AskButton({ disabled, label, onOpen }: { disabled: boolean; label: string; onOpen: () => void }) {
  if (!useCanAsk("aiAskAll")) return null;
  return (
    <IconButton
      icon={MessageCircleQuestion}
      label={label}
      hint="Searches your files and sends your question, a map of them and the pages the AI picks to the selected AI provider"
      disabled={disabled}
      action={() => {
        onOpen();
        return false;
      }}
    />
  );
}
