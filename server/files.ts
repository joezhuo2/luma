import { copyFile, open, readFile, rename } from "node:fs/promises";
import path from "node:path";

const queues = new Map<string, Promise<unknown>>();

export function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn);
  queues.set(key, run.catch(() => undefined));
  return run;
}

export const isMissing = (err: unknown) => (err as NodeJS.ErrnoException).code === "ENOENT";

export type Loaded<T> = { state: "missing" } | { state: "damaged" } | { state: "ok"; value: T };

export async function loadJson<T>(file: string, ok: (value: unknown) => value is T): Promise<Loaded<T>> {
  let raw: string;
  try {
    raw = await readFile(file, "utf-8");
  } catch (err) {
    if (isMissing(err)) return { state: "missing" };
    throw err;
  }
  try {
    const value: unknown = JSON.parse(raw);
    return ok(value) ? { state: "ok", value } : { state: "damaged" };
  } catch {
    return { state: "damaged" };
  }
}

export async function setAside(file: string): Promise<string> {
  const kept = `${file}.damaged-${Date.now()}`;
  await rename(file, kept);
  console.error(`[files] ${path.basename(file)} was damaged and is kept as ${path.basename(kept)}`);
  return path.basename(kept);
}

export async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp`;
  const handle = await open(tmp, "w", 0o600);
  try {
    await handle.writeFile(text, "utf-8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, file);
}

export async function backUp(file: string): Promise<void> {
  try {
    await copyFile(file, `${file}.bak`);
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
}
