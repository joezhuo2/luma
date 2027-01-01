import { useState, type ReactNode, type SyntheticEvent } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { m, useIsPresent, type MotionProps } from "framer-motion";

import { modalMotion } from "@/lib/motion/motion";
import { cn } from "@/lib/utils";

const SCRIMS = {
  background: { className: "", style: { background: "hsl(var(--background) / 0.8)" } },
  blur: { className: "bg-black/60 backdrop-blur-sm", style: undefined },
  search: { className: "search-overlay-backdrop", style: undefined },
};

const swallow = (e: SyntheticEvent) => {
  e.preventDefault();
  e.stopPropagation();
};
const CLOSING = { onClickCapture: swallow, onKeyDownCapture: swallow, onSubmitCapture: swallow };

interface ModalDialogProps {
  onClose: () => void;
  locked?: boolean;
  dirty?: boolean;
  scrim?: keyof typeof SCRIMS;
  motion?: MotionProps;
  described?: boolean;
  panel?: string;
  place?: string;
  className?: string;
  children: ReactNode;
}

export function ModalDialog({ onClose, locked, dirty, scrim = "blur", motion = modalMotion, described, panel = "glass-card", place = "items-center", className, children }: ModalDialogProps) {
  const { className: scrimClass, style: scrimStyle } = SCRIMS[scrim];
  const [opener] = useState(() => document.activeElement);
  const present = useIsPresent();
  const dismiss = () => {
    if (!locked && !dirty) onClose();
  };
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && dismiss()}>
      <DialogPrimitive.Overlay asChild>
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className={cn("fixed inset-0 z-50", scrimClass)}
          style={scrimStyle}
          onClick={dismiss}
        />
      </DialogPrimitive.Overlay>
      <div className={cn("pointer-events-none fixed inset-0 z-50 flex justify-center p-4", place)}>
        <DialogPrimitive.Content
          asChild
          aria-modal="true"
          {...(described ? {} : { "aria-describedby": undefined })}
          onOpenAutoFocus={(e) => {
            const panel = e.currentTarget as HTMLElement;
            const first = panel.querySelector<HTMLElement>("input, textarea, select, button");
            const iconFirst = first instanceof HTMLButtonElement && !first.textContent;
            const field = panel.querySelector<HTMLElement>("[data-autofocus]") ?? (iconFirst ? panel : null);
            if (!field) return;
            e.preventDefault();
            field.focus();
          }}
          onEscapeKeyDown={(e) => {
            if (document.querySelector("[data-popup]")) e.preventDefault();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
          }}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <m.div {...motion} {...(present ? {} : CLOSING)} className={cn(panel, "pointer-events-auto w-full outline-none", className)}>
            {children}
          </m.div>
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Root>
  );
}
