import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { appUi, useAppUi } from "@/lib/appUi";
import { KINDS, toRef, type Item, type ItemKind, type ItemRef } from "@/lib/items";
import type { TabId } from "@/modules/registry";

export const pageOf = ({ kind, id }: ItemRef): TabId => (kind === "subscription" && id.startsWith("mail:") ? "mail" : KINDS[kind].page);

export const openItem = (item: ItemRef) => appUi.setOpenItem(toRef(item));

export const leaveWhen = (dirty: boolean, close: () => void) => () => {
  if (dirty) {
    toast("Save or discard your changes first");
    return false;
  }
  close();
  return true;
};

export function useOpenRequest(kind: ItemKind, open: (item: ItemRef) => void | (() => void), ready = true, prefix = "") {
  const asked = useAppUi((s) => (s.openItem?.kind === kind && s.openItem.id.startsWith(prefix) ? s.openItem : null));
  const latest = useRef(open);
  latest.current = open;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!asked || !ready) return;
    appUi.setOpenItem(null);
    stop.current?.();
    stop.current = latest.current(asked) || null;
  }, [asked, ready]);
  useEffect(() => () => stop.current?.(), []);
}

export function useOpened(item: Item | null, leave?: () => boolean) {
  const latest = useRef(leave);
  latest.current = leave;
  const text = item && JSON.stringify(item);
  useEffect(() => {
    if (!text) return;
    const opened = { item: JSON.parse(text) as Item, leave: () => latest.current?.() ?? true };
    appUi.setOpened(opened);
    return () => {
      if (appUi.getState().opened === opened) appUi.setOpened(null);
    };
  }, [text]);
}
