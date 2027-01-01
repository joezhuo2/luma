import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ClipboardEvent } from "react";

const write = vi.hoisted(() => vi.fn(async (path: string) => ({ path, mtime: 1 })));
vi.mock("../native/vaultNative", async (original) => ({ ...(await original<typeof import("../native/vaultNative")>()), writeVaultBinary: write }));
vi.mock("@/modules/observatory/aiImages", async (original) => ({ ...(await original<typeof import("@/modules/observatory/aiImages")>()), imageFromFile: async (f: File) => ({ name: f.name, mediaType: f.type, data: "AAAA" }) }));

import { cleanImages, MAX_IMAGES, useChatImages } from "./chatImages";

const png = (name = "a.png") => new File(["x"], name, { type: "image/png" });
const paste = (files: File[], text = "") => ({ clipboardData: { files, getData: () => text }, preventDefault: vi.fn() }) as unknown as ClipboardEvent;

function box(images: string[] = []) {
  const store = { images, get: () => ({ images: store.images }), setImages: (next: string[]) => void (store.images = next) };
  return { store, hook: renderHook(() => useChatImages("Jobs", store)) };
}

it("keeps only image paths of a chat folder", () => {
  expect(cleanImages(["Jobs/_chats/images/a1.png", "../_chats/images/a.png", "C:\\a.png", "Jobs/a.png", 3])).toEqual(["Jobs/_chats/images/a1.png"]);
  expect(cleanImages("x")).toEqual([]);
});

it("saves a pasted screenshot in the vault, and leaves pasted text alone", async () => {
  const { store, hook } = box();
  const shot = paste([png()]);
  await act(async () => hook.result.current.onPaste(shot));
  await waitFor(() => expect(store.images).toHaveLength(1));
  expect(store.images[0]).toMatch(/^Jobs\/_chats\/images\/\w+\.png$/);
  expect(shot.preventDefault).toHaveBeenCalled();
  const table = paste([png()], "a table");
  await act(async () => hook.result.current.onPaste(table));
  expect(table.preventDefault).not.toHaveBeenCalled();
  expect(store.images).toHaveLength(1);
});

it("takes images only, and no more than fit", async () => {
  const { store, hook } = box(Array.from({ length: MAX_IMAGES - 1 }, (_, i) => `Jobs/_chats/images/${i}.png`));
  await act(async () => hook.result.current.add([new File(["x"], "a.pdf", { type: "application/pdf" }), png(), png("b.png")]));
  expect(store.images).toHaveLength(MAX_IMAGES);
  expect(hook.result.current.saving).toBe(false);
});
