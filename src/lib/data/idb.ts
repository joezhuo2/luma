import { legacyReady } from "@/lib/native/legacy";

export async function idbStore(db: string, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  await legacyReady;
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(db, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("data");
    open.onsuccess = () => resolve(open.result.transaction("data", mode).objectStore("data"));
    open.onerror = () => reject(open.error);
  });
}

export function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
