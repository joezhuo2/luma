import { useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m } from "framer-motion";
import { ChevronLeft, ChevronRight, FolderOpen, ImagePlus, Loader2, X } from "lucide-react";
import { VaultImage } from "@/components/Markdown";
import { IconButton } from "@/components/ui/icon-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { toast } from "sonner";
import { revealVaultPath } from "@/lib/vaultNative";

const GONE = <span className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] text-muted-foreground">Image not found</span>;

function Viewer({ paths, at, onMove, onClose }: { paths: string[]; at: number; onMove: (at: number) => void; onClose: () => void }) {
  const many = paths.length > 1;
  const step = (by: number) => onMove((at + by + paths.length) % paths.length);
  return (
    <ModalDialog onClose={onClose} panel="glass-card" className="w-fit max-w-[92vw] p-3">
      <div
        data-autofocus
        tabIndex={-1}
        role="group"
        aria-label={`Image ${at + 1} of ${paths.length}`}
        className="space-y-3 outline-none"
        onKeyDown={(e) => {
          if (!many || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
          e.preventDefault();
          step(e.key === "ArrowLeft" ? -1 : 1);
        }}
      >
        <div className="flex min-h-40 min-w-40 items-center justify-center" data-private>
          <VaultImage key={paths[at]} path={paths[at]!} alt={`Attached image ${at + 1}`} className="max-h-[78vh] max-w-full rounded-md object-contain" fallback={GONE} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {many && (
              <>
                <IconButton icon={ChevronLeft} label="Previous image" variant="ghost" onClick={() => step(-1)} />
                <span className="text-xs tabular-nums text-muted-foreground">
                  {at + 1} / {paths.length}
                </span>
                <IconButton icon={ChevronRight} label="Next image" variant="ghost" onClick={() => step(1)} />
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <IconButton icon={FolderOpen} label="Show in folder" variant="ghost" onClick={() => void revealVaultPath(paths[at]!).catch(() => toast.error("Could not show the image", { description: "It may have been moved or deleted." }))} />
            <IconButton icon={X} label="Close" variant="ghost" onClick={onClose} />
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}

/** Thumbnails of the images of one message. A click enlarges one. */
export function ChatImages({ paths, onRemove }: { paths: string[]; onRemove?: (path: string) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const at = open === null ? null : Math.min(open, paths.length - 1);
  return (
    <>
      <ul aria-label="Attached images" className="flex flex-wrap gap-2">
        <AnimatePresence initial={false}>
          {paths.map((path, i) => (
            <m.li key={path} layout="position" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.15 }} className="group relative h-16 w-16">
              <button
                type="button"
                aria-label={`Enlarge image ${i + 1}`}
                onClick={() => setOpen(i)}
                className="h-full w-full overflow-hidden rounded-lg border border-border/50 bg-background/20 transition-colors hover:border-primary/60 active:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                data-private
              >
                <VaultImage path={path} alt="" className="h-full w-full object-cover" fallback={GONE} />
              </button>
              {onRemove && (
                <button
                  type="button"
                  aria-label={`Remove image ${i + 1}`}
                  onClick={() => onRemove(path)}
                  className="absolute right-1 top-1 rounded-full bg-background/80 p-0.5 text-muted-foreground transition-colors hover:bg-background hover:text-foreground active:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              )}
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
      {createPortal(<AnimatePresence>{at !== null && at >= 0 && <Viewer key="viewer" paths={paths} at={at} onMove={setOpen} onClose={() => setOpen(null)} />}</AnimatePresence>, document.body)}
    </>
  );
}

export function AttachButton({ picker, saving, onFiles }: { picker: RefObject<HTMLInputElement>; saving: boolean; onFiles: (files: File[]) => void }) {
  return (
    <>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Images to attach"
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <IconButton icon={saving ? Loader2 : ImagePlus} label={saving ? "Attaching..." : "Attach images"} spinning={saving} onClick={() => picker.current?.click()} />
    </>
  );
}

export function DropHint({ over }: { over: boolean }) {
  return (
    <AnimatePresence>
      {over && (
        <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary/60 bg-background/80 text-sm font-medium">
          Drop images to attach them
        </m.div>
      )}
    </AnimatePresence>
  );
}
