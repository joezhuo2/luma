import { type ButtonHTMLAttributes, type MouseEventHandler, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const TRIGGER_CLASS =
  "flex w-full items-center justify-between gap-2 rounded-lg bg-secondary/50 px-3 py-2.5 text-left text-sm text-foreground outline-none transition-colors hover:bg-secondary/70 focus-visible:ring-1 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-50";

const PANEL_CLASS =
  "overflow-hidden rounded-xl border border-border/60 bg-popover/95 text-popover-foreground shadow-2xl shadow-black/50 ring-1 ring-white/5 backdrop-blur-xl";

const ROW_CLASS =
  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors";

const MAX_PANEL_HEIGHT = 288;

/* ── positioning ── */

type Placement = "top" | "bottom";

interface PopupPos {
  top: number;
  left: number;
  width?: number;
  placement: Placement;
}

/**
 * Pin a portalled panel to its trigger using fixed coordinates, flipping above
 * the trigger when the viewport has no room below.
 */
export function usePopupPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement>,
  panelRef: RefObject<HTMLElement>,
  matchTriggerWidth: boolean,
  /** Re-measures when it changes, for a panel whose content changes size while open. */
  remeasureKey?: unknown,
): PopupPos | null {
  const [pos, setPos] = useState<PopupPos | null>(null);

  const update = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const panelHeight = Math.min(
      panelRef.current?.offsetHeight || MAX_PANEL_HEIGHT,
      MAX_PANEL_HEIGHT,
    );
    const roomBelow = window.innerHeight - rect.bottom - 8;
    const roomAbove = rect.top - 8;
    const placement: Placement =
      roomBelow < panelHeight && roomAbove > roomBelow ? "top" : "bottom";

    const width = matchTriggerWidth ? rect.width : undefined;
    const panelWidth = width ?? panelRef.current?.offsetWidth ?? rect.width;
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - panelWidth - 8),
    );
    const top =
      placement === "bottom"
        ? rect.bottom + 6
        : Math.max(8, rect.top - 6 - panelHeight);

    setPos({ top, left, width, placement });
  }, [matchTriggerWidth, panelRef, triggerRef]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    update();
    // Re-measure once the panel has actually rendered, so the flip decision and
    // the "above" offset use its real height rather than the max estimate.
    const raf = requestAnimationFrame(update);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, update, remeasureKey]);

  return pos;
}

/** Close on outside pointer-down or Escape. */
export function useDismiss(
  open: boolean,
  onClose: () => void,
  refs: RefObject<HTMLElement>[],
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (refs.some((r) => r.current?.contains(target))) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Swallow it, otherwise the surrounding dialog closes too.
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, onClose, refs]);
}

/** The portalled, animated panel shared by every control below. */
export function Popup({
  open,
  pos,
  panelRef,
  role,
  children,
}: {
  open: boolean;
  pos: PopupPos | null;
  panelRef: RefObject<HTMLDivElement>;
  role?: string;
  children: ReactNode;
}) {
  const offset = pos?.placement === "top" ? 4 : -4;
  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          ref={panelRef}
          role={role}
          // Lets a popup that holds other controls tell their portalled panels
          // apart from an outside click (see TaskViewMenu).
          data-popup=""
          initial={{ opacity: 0, scale: 0.97, y: offset }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: offset }}
          transition={{ duration: 0.13, ease: "easeOut" }}
          style={{
            position: "fixed",
            top: pos?.top ?? 0,
            left: pos?.left ?? 0,
            width: pos?.width,
            visibility: pos ? "visible" : "hidden",
            pointerEvents: "auto",
          }}
          className={cn("z-[120]", PANEL_CLASS)}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function usePopup(matchTriggerWidth: boolean) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pos = usePopupPosition(open, triggerRef, panelRef, matchTriggerWidth);
  const close = useCallback(() => setOpen(false), []);
  const dismissRefs = useMemo(() => [triggerRef, panelRef], []);
  useDismiss(open, close, dismissRefs);
  return { open, setOpen, close, pos, triggerRef, panelRef };
}

// Keep the highlighted row visible while arrowing through a long list.
// Not on hover: the row under a still cursor changes as the list scrolls,
// and revealing it would pull the list back against the wheel.
export function useScrollToActive(open: boolean, active: number, reveal?: RefObject<boolean>) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || reveal?.current === false) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active, reveal]);
  return listRef;
}

export function PopupChevron({ open, onMouseDown }: { open: boolean; onMouseDown?: MouseEventHandler }) {
  return <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-180")} onMouseDown={onMouseDown} />;
}

interface PopupOptionProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  index: number;
  active: boolean;
  selected: boolean;
}

export function PopupOption({ index, active, selected, children, ...props }: PopupOptionProps) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-index={index}
      {...props}
      className={cn(ROW_CLASS, "rounded-lg", active ? "bg-primary/20 text-foreground" : "text-foreground/80")}
    >
      {children}
      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
    </button>
  );
}
