import { toast } from "@/lib/app/toast";
import { createVaultNote } from "@/hooks/useVault";
import { UNDO_MS } from "@/lib/app/undo";
import { importVaultFile, listNotesNative, readVaultBinary, trashVaultPath } from "@/lib/native/vaultNative";
import { errorText } from "./errorText";
import { detectType } from "./resources/detect";
import { filedTitle, isFiledIn, moveResource, place, sidecarNote, undoFile } from "./resources/ingest";
import { pdfStem } from "./resources/paths";
import { readPdf } from "./resources/pdf";
import type { ResourceType } from "./resources/types";
import { readObservatorySettings } from "./settings";
import { coursesIn } from "./useObservatory";

export async function listTopics(): Promise<{ id: string; name: string }[]> {
  const { folder } = readObservatorySettings();
  return coursesIn(await listNotesNative(), folder)
    .filter(({ course }) => !course.archived)
    .map(({ course }) => ({ id: course.code, name: course.name && course.name !== course.code ? `${course.code} ${course.name}` : course.code }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function fileFromDisk(source: string, code: string): Promise<null> {
  const name = source.slice(Math.max(source.lastIndexOf("\\"), source.lastIndexOf("/")) + 1);
  const { folder } = readObservatorySettings();
  const notes = await listNotesNative();
  if (!coursesIn(notes, folder).some((e) => e.course.code === code)) throw new Error("That topic is not there any more");
  if (isFiledIn(notes, folder, code, `${pdfStem(name)}.pdf`)) throw new Error(`${name} is already filed there`);
  let type: ResourceType = "other";
  const held = await place(null, "other", pdfStem(name), {
    putPdf: (to) => importVaultFile(source, to),
    putSidecar: async (to) => {
      const doc = await readVaultBinary(to.pdf).then((b) => readPdf(new Uint8Array(b))).catch(() => null);
      if (doc) type = detectType(doc, name).type;
      await createVaultNote({ path: to.sidecar, content: sidecarNote(type, to.pdf, doc?.title ?? name.replace(/\.pdf$/i, "")), overwrite: false });
    },
    undoPdf: (to) => trashVaultPath(to),
  });
  const filed = await moveResource(held.sidecar, code, type).catch(async (err) => {
    await undoFile(held).catch(() => undefined);
    throw err;
  });
  toast(filedTitle(name, filed), {
    duration: UNDO_MS,
    action: { label: "Undo", onClick: () => void undoFile(filed).catch((err: unknown) => toast.error(`Could not undo ${name}`, { description: errorText(err) })) },
  });
  return null;
}
