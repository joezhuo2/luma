import { useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { m, type MotionProps } from "framer-motion";

import { modalMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

const SCRIMS = {
  background: { className: "", style: { background: "hsl(var(--background) / 0.8)" } },
  blur: { className: "bg-black/60 backdrop-blur-sm", style: undefined },
  search: { className: "search-overlay-backdrop", style: undefined },
};

interface ModalDialogProps {
  onClose: () => void;
  locked?: boolean;
  scrim?: keyof typeof SCRIMS;
  motion?: MotionProps;
  described?: boolean;
  panel?: string;
  place?: string;
  className?: string;
  children: ReactNode;
}

export function ModalDialog({ onClose, locked, scrim = "blur", motion = modalMotion, described, panel = "glass-card", place = "items-center", className, children }: ModalDialogProps) {
  const { className: scrimClass, style: scrimStyle } = SCRIMS[scrim];
  const [opener] = useState(() => document.activeElement);
  const dismiss = () => {
    if (!locked) onClose();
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
            const field = (e.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-autofocus]");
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
          <m.div {...motion} className={cn(panel, "pointer-events-auto w-full outline-none", className)}>
            {children}
          </m.div>
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Root>
  );
}
