import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { toast } from "@/lib/app/toast";
import type { AiImage } from "@/modules/observatory/aiImages";
import { canvasImage, imageFromFile, isAiImage } from "@/modules/observatory/aiImages";
import { uid } from "@/modules/observatory/marks";
import { readVaultBinary, trashVaultPath, writeVaultBinary } from "../native/vaultNative";
import { errorText } from "@/lib/values";

export const MAX_IMAGES = 10;
export const ONLY_IMAGES = "Look at the attached images.";

const PATH = /^(?!.*\.\.)[^\\:]+\/_chats\/images\/[\w-]+\.(?:png|jpg)$/;
export const cleanImages = (v: unknown): string[] => (Array.isArray(v) ? v.filter((p): p is string => typeof p === "string" && PATH.test(p)).slice(0, MAX_IMAGES) : []);

async function readImage(file: File): Promise<AiImage> {
  if (isAiImage(file)) return imageFromFile(file);
  const bitmap = await createImageBitmap(file);
  try {
    return canvasImage(bitmap, file.name);
  } finally {
    bitmap.close();
  }
}

export async function saveImage(folder: string, file: File): Promise<string> {
  const { mediaType, data } = await readImage(file).catch(() => {
    throw new Error(`${file.name || "The image"} can't be read. Attach a PNG, JPEG, WebP or GIF.`);
  });
  const path = `${folder}/_chats/images/${uid()}.${mediaType === "image/png" ? "png" : "jpg"}`;
  await writeVaultBinary(path, Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), false);
  return path;
}

export async function loadImage(path: string): Promise<AiImage> {
  const bytes = new Uint8Array(await readVaultBinary(path));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { name: path, mediaType: path.endsWith(".png") ? "image/png" : "image/jpeg", data: btoa(binary) };
}

interface ImageStore {
  get: () => { images: string[] };
  setImages: (images: string[]) => void;
}

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

/** Pasting, dropping and picking images for the message box of a chat. */
export function useChatImages(folder: string, store: ImageStore) {
  const [saving, setSaving] = useState(0);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const add = async (all: File[]) => {
    const files = all.filter((f) => f.type.startsWith("image/"));
    if (files.length < all.length) toast.error("Only images can be attached", { description: "Attach a PNG, JPEG, WebP or GIF." });
    const room = MAX_IMAGES - store.get().images.length - saving;
    if (files.length > room) toast.error(`Up to ${MAX_IMAGES} images fit in one message`);
    const taken = files.slice(0, Math.max(0, room));
    if (!taken.length) return;
    setSaving((n) => n + taken.length);
    for (const file of taken) {
      try {
        store.setImages([...store.get().images, await saveImage(folder, file)]);
      } catch (err) {
        toast.error("Could not attach the image", { description: errorText(err) });
      } finally {
        setSaving((n) => n - 1);
      }
    }
  };

  return {
    saving: saving > 0,
    over,
    picker,
    add,
    remove: (path: string) => {
      store.setImages(store.get().images.filter((p) => p !== path));
      void trashVaultPath(path).catch(() => undefined);
    },
    onPaste: (e: ClipboardEvent) => {
      const files = [...e.clipboardData.files];
      if (!files.length || e.clipboardData.getData("text/plain")) return;
      e.preventDefault();
      void add(files);
    },
    drop: {
      onDragOver: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(false);
        void add([...e.dataTransfer.files]);
      },
    },
  };
}
