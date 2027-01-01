export const OLD_SLUGS = ["luma", "crystal-os"];
const NEW = "luna";

const OLD_MARK = /<!-- (\/?)(?:luma|crystal-os):(today|day) -->/g;
export const renameMarks = (raw: string) => raw.replace(OLD_MARK, `<!-- $1${NEW}:$2 -->`);

const renamed = (name: string): string | null => {
  const old = OLD_SLUGS.find((s) => name.startsWith(`${s}-`) || name.startsWith(`${s}:`));
  return old ? NEW + name.slice(old.length) : null;
};

export function renameKeys(storage: Storage): void {
  for (const key of Object.keys(storage)) {
    const next = renamed(key);
    if (!next) continue;
    const value = storage.getItem(key);
    storage.removeItem(key);
    if (value === null || storage.getItem(next) !== null) continue;
    try {
      storage.setItem(next, value);
    } catch {
      storage.setItem(key, value);
    }
  }
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function copyDb(from: string, to: string): Promise<void> {
  const src = await done(indexedDB.open(from));
  try {
    const stores = await Promise.all(
      [...src.objectStoreNames].map(async (name) => {
        const store = src.transaction(name).objectStore(name);
        const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
        return { name, keys, values, keyPath: store.keyPath, autoIncrement: store.autoIncrement };
      }),
    );
    const open = indexedDB.open(to, src.version);
    open.onupgradeneeded = () => {
      for (const s of stores) open.result.createObjectStore(s.name, { keyPath: s.keyPath ?? undefined, autoIncrement: s.autoIncrement });
    };
    const dest = await done(open);
    try {
      if (stores.length === 0) return;
      const tx = dest.transaction(stores.map((s) => s.name), "readwrite");
      for (const s of stores) {
        const store = tx.objectStore(s.name);
        s.values.forEach((value, i) => (s.keyPath === null ? store.put(value, s.keys[i]) : store.put(value)));
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      dest.close();
    }
  } finally {
    src.close();
  }
}

async function renameDbs(): Promise<void> {
  const dbs = await indexedDB.databases();
  const names = new Set(dbs.map((d) => d.name));
  for (const { name } of dbs) {
    const next = name && renamed(name);
    if (!next || names.has(next)) continue;
    await copyDb(name, next);
    await done(indexedDB.deleteDatabase(name));
  }
}

try {
  if (typeof localStorage !== "undefined") renameKeys(localStorage);
} catch (err) {
  console.warn("[luna] could not rename saved settings:", err);
}

async function migrateDbs(): Promise<void> {
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return;
  try {
    if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request("luna-legacy", renameDbs);
    else await renameDbs();
  } catch (err) {
    console.warn("[luna] could not rename saved databases:", err);
  }
}

export const legacyReady = migrateDbs();
