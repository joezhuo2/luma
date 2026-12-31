import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { appUi, useAppUi } from "@/lib/appUi";
import { toRef, type ItemKind, type ItemRef } from "@/lib/items";

export const openItem = (item: ItemRef) => appUi.setOpenItem(toRef(item));

export const leaveWhen = (dirty: boolean, close: () => void) => () => {
  if (dirty) {
    toast("Save or discard your changes first");
    return false;
  }
  close();
  return true;
};

export function useOpenRequest(kind: ItemKind, open: (item: ItemRef) => void, ready = true, prefix = "") {
  const asked = useAppUi((s) => (s.openItem?.kind === kind && s.openItem.id.startsWith(prefix) ? s.openItem : null));
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    if (!asked || !ready) return;
    appUi.setOpenItem(null);
    latest.current(asked);
  }, [asked, ready]);
}

export function useOpened(item: ItemRef | null, leave?: () => boolean) {
  const latest = useRef(leave);
  latest.current = leave;
  const text = item && JSON.stringify(toRef(item));
  useEffect(() => {
    if (!text) return;
    const opened = { item: JSON.parse(text) as ItemRef, leave: () => latest.current?.() ?? true };
    appUi.setOpened(opened);
    return () => {
      if (appUi.getState().opened === opened) appUi.setOpened(null);
    };
  }, [text]);
}
