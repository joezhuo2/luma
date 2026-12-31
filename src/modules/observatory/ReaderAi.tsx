import { useMemo } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AiChat } from "./AiChat";
import { askScope, type AskScope, type AskTurn } from "./aiAsk";
import { imageUrl, type AiImage } from "./aiImages";
import { streamCapture } from "./aiStudy";
import { PDF_MARKS_PROMPT, REGION_MARKS_PROMPT } from "./marks";
import { useObservatoryAi, useObservatorySettings } from "./settings";

const DEFAULT_ASK = "Help me with what I highlighted.";

interface Props { image: AiImage | null; onClear: () => void; scope?: AskScope; onPage?: (page: number) => void; turns?: AskTurn[]; onTurns?: (turns: AskTurn[]) => void }

export function ReaderAi({ image, onClear, scope, onPage, turns, onTurns }: Props) {
  const ai = useObservatoryAi();
  const { aiCaptureAsk, aiAskResource } = useObservatorySettings();
  const src = useMemo(() => (image ? imageUrl(image) : ""), [image]);

  if (!ai) return <p className="text-sm text-muted-foreground">Pick an AI provider in Settings → The Observatory to ask about a region of the page.</p>;
  if (!image && aiAskResource && scope)
    return (
      <AiChat
        run={(t, onEvent, onSources, signal, browser) => askScope(scope, t, onEvent, onSources, signal, { extraSystem: PDF_MARKS_PROMPT, browser })}
        label="Ask about this PDF"
        placeholder="Ask about this PDF, or drag a box over the page to ask about one region"
        finding
        stripMarks
        initialTurns={turns}
        onTurns={onTurns}
        onSource={(s) => s.page && onPage?.(s.page)}
      />
    );
  if (!image) return <p className="text-sm text-muted-foreground">Drag a box over the page to ask the AI about that question or subtopic.</p>;

  return (
    <AiChat
      run={(t, onEvent, _onSources, signal, browser) => streamCapture(image, t, onEvent, signal, REGION_MARKS_PROMPT, browser)}
      label="Ask about the captured region"
      placeholder="What do you want to know? Leave blank for a general explanation"
      defaultAsk={DEFAULT_ASK}
      autoAsk={aiCaptureAsk}
      stripMarks
      initialTurns={turns}
      onTurns={onTurns}
    >
      <div className="relative w-fit">
        <img src={src} alt="Captured region" className="max-h-40 rounded-md border border-border/60 bg-white object-contain" />
        <Button type="button" variant="secondary" size="icon" className="absolute right-1 top-1 h-6 w-6" aria-label="Remove captured region" onClick={onClear}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </AiChat>
  );
}
