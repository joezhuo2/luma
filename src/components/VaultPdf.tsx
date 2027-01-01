import { useEffect, useRef, useState } from "react";
import { readVaultBinary } from "@/lib/native/vaultNative";

const MAX_PAGES = 10;

export default function VaultPdf({ path, page, label }: { path: string; page?: number; label?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pages, setPages] = useState<number | "failed" | null>(null);

  useEffect(() => {
    let live = true;
    let close = () => {};
    const holder = ref.current;
    holder?.replaceChildren();
    (async () => {
      const { openPdf, renderPage } = await import("@/modules/observatory/resources/pdf");
      const doc = await openPdf(new Uint8Array(await readVaultBinary(path)));
      close = () => void doc.loadingTask.destroy();
      if (!live) return close();
      setPages(doc.numPages);
      const [from, to] = page ? [page, page] : [1, MAX_PAGES];
      for (let n = from; n <= Math.min(doc.numPages, to) && live; n++) {
        const canvas = await renderPage(doc, n, 1.5);
        canvas.style.width = "100%";
        canvas.style.height = "auto";
        if (live) holder?.append(canvas);
      }
    })().catch(() => live && setPages("failed"));
    return () => {
      live = false;
      close();
    };
  }, [path, page]);

  if (pages === "failed") return <span className="text-xs text-muted-foreground">PDF not found: {path}</span>;
  return (
    <span className="block space-y-2">
      <span className="block text-xs text-muted-foreground">
        {page ? (label ?? `${path}, p. ${page}`) : path}
        {!page && typeof pages === "number" && pages > MAX_PAGES && ` · first ${MAX_PAGES} of ${pages} pages`}
      </span>
      <span ref={ref} role="img" aria-label={page ? `Page ${page} of ${path}` : `PDF ${path}`} className="block space-y-2 [&>canvas]:rounded-md [&>canvas]:bg-white" />
    </span>
  );
}
