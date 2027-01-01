import { useCallback, useState } from "react";
import { useLinkActions } from "@/hooks/useItemLinks";
import { appUi } from "@/lib/app/appUi";
import type { ItemKind } from "@/lib/items/items";
import type { DraftFor, DraftTarget, SendDraft } from "@/lib/items/sendTo";

export const draftNow = <T extends DraftTarget>(target: T): DraftFor<T> | null => {
  const draft = appUi.getState().draft;
  return draft?.target === target ? (draft as DraftFor<T>) : null;
};

export function useLinkSent() {
  const { add } = useLinkActions();
  return useCallback(
    (draft: SendDraft | null, saved: { id: string; title: string; meta?: Record<string, string> }) => {
      if (!draft) return;
      if (appUi.getState().draft === draft) appUi.setDraft(null);
      const kind: ItemKind = draft.target;
      void add({ kind, ...saved }, draft.source);
    },
    [add],
  );
}

export function useDraft<T extends DraftTarget>(target: T) {
  const [draft] = useState(() => draftNow(target));
  const link = useLinkSent();
  const saved = useCallback((made: { id: string; title: string; meta?: Record<string, string> }) => link(draft, made), [link, draft]);
  return { draft: draft?.fields as DraftFor<T>["fields"] | undefined, saved };
}
