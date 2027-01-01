import { useEffect, useState } from "react";
import { AnimatePresence } from "framer-motion";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { OneBox } from "@/components/OneBox";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { useOneBox } from "@/hooks/useOneBox";
import { usePortalOcclusion } from "@/hooks/usePortal";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { browserDesk } from "@/lib/ai/claudeBrowser";
import { boxBusy, type BoxState } from "@/lib/ai/oneBox";

/** The one box inside the app, opened from the search bar. The hotkey's own window is CommandBox. */
export default function OneBoxDialog() {
  const open = useAppUi((s) => s.oneBox);
  const { run, undo, stop, open: openSource } = useOneBox();
  const [state, setState] = useState<BoxState | null>(null);
  const busy = boxBusy(state);
  const close = () => appUi.setOneBox(null);
  usePortalOcclusion(!!open);
  useEffect(() => {
    if (open) setState(null);
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <div key="box" className="search-overlay">
          <ModalDialog onClose={close} locked={busy} scrim="search" panel="search-overlay-panel" place="items-start pt-[18vh]" className="max-w-[640px] overflow-hidden rounded-xl">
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
              onBrowser={browserDesk.answer}
            />
          </ModalDialog>
        </div>
      )}
    </AnimatePresence>
  );
}
