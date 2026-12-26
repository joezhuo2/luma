import { useEffect, useState } from "react";
import { AnimatePresence } from "framer-motion";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { OneBox } from "@/components/OneBox";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { useOneBox } from "@/hooks/useOneBox";
import { usePortalOcclusion } from "@/hooks/usePortal";
import { appUi, useAppUi } from "@/lib/appUi";
import type { BoxState } from "@/lib/oneBox";

/** The one box inside the app, opened from the search bar. The hotkey's own window is CommandBox. */
export default function OneBoxDialog() {
  const open = useAppUi((s) => s.oneBox);
  const { run, undo, stop, open: openSource } = useOneBox();
  const [state, setState] = useState<BoxState | null>(null);
  const busy = state?.phase === "working" || (state?.phase === "answer" && !state.done);
  const close = () => appUi.setOneBox(null);
  usePortalOcclusion(!!open);
  useEffect(() => {
    if (open) setState(null);
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <ModalDialog onClose={close} locked={busy} className="max-w-2xl bg-[#0b1020]">
          <DialogPrimitive.Title className="sr-only">Log or ask</DialogPrimitive.Title>
          <OneBox
            state={state}
            start={open.text}
            mode={open.mode}
            onRun={(next) => void run(next, setState)}
            onUndo={() => void undo(setState)}
            onStop={() => {
              stop();
              setState(null);
            }}
            onOpen={(target) => {
              close();
              void openSource(target);
            }}
            onClose={close}
          />
        </ModalDialog>
      )}
    </AnimatePresence>
  );
}
