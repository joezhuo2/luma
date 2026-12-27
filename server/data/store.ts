import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { CalendarError as DataError } from "../calendar/errors";
import { backUp, loadJson, serial as queued, setAside, writeAtomic } from "../files";
import { type Db, type Query, type Row, type Table, TABLES, runQuery, tablesFor } from "./query";

const DIR = "data";
const META = "meta.json";

export interface DataMeta {
  importedAt?: string;
  skippedAt?: string;
}

const isRows = (value: unknown): value is Row[] => Array.isArray(value);
const isMeta = (value: unknown): value is DataMeta => !!value && typeof value === "object" && !Array.isArray(value);

export function createDataStore(rootDir: string) {
  const dir = path.join(rootDir, DIR);

  async function readJson<T>(name: string, empty: T, ok: (value: unknown) => value is T): Promise<T> {
    const file = path.join(dir, name);
    const main = await loadJson(file, ok);
    if (main.state === "ok") return main.value;
    const backup = await loadJson(`${file}.bak`, ok);
    const kept = main.state === "damaged" ? await setAside(file) : null;
    if (backup.state === "ok") {
      await writeAtomic(file, JSON.stringify(backup.value));
      return backup.value;
    }
    if (backup.state === "damaged") await setAside(`${file}.bak`);
    if (kept) throw new DataError(`${name} was damaged and has no backup. Luna kept it as ${kept} and started an empty one. Try again.`, 500);
    return empty;
  }

  async function writeJson(name: string, value: unknown) {
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, name);
    await backUp(file);
    await writeAtomic(file, JSON.stringify(value));
  }

  const readTable = (table: Table) => readJson<Row[]>(`${table}.json`, [], isRows);

  const serial = <T>(fn: () => Promise<T>) => queued(dir, fn);

  return {
    run(q: Query): Promise<Row[] | null> {
      return serial(async () => {
        const db: Db = {};
        for (const table of tablesFor(q)) db[table] = await readTable(table);
        const { data, changed } = runQuery(db, q, { now: () => new Date().toISOString(), newId: randomUUID });
        for (const table of changed) await writeJson(`${table}.json`, db[table]);
        return data;
      });
    },

    meta(): Promise<DataMeta> {
      return serial(() => readJson<DataMeta>(META, {}, isMeta));
    },

    merge(incoming: Db, meta: DataMeta): Promise<void> {
      return serial(async () => {
        for (const table of TABLES) {
          const rows = incoming[table];
          if (!rows?.length) continue;
          const ids = new Set(rows.map((r) => r.id));
          await writeJson(`${table}.json`, [...(await readTable(table)).filter((r) => !ids.has(r.id)), ...rows]);
        }
        await writeJson(META, meta);
      });
    },
  };
}

export type DataStore = ReturnType<typeof createDataStore>;
