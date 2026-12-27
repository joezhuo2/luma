import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseQuery } from "./query";
import { createDataStore } from "./store";

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "data-store-"));
  file = path.join(dir, "data", "tasks.json");
});

afterEach(() => rm(dir, { recursive: true, force: true }));

const insert = (name: string) => parseQuery({ table: "tasks", op: "insert", rows: [{ name }] });
const names = async (store: ReturnType<typeof createDataStore>) => ((await store.run(parseQuery({ table: "tasks", op: "select" }))) ?? []).map((r) => r.name);
const kept = async () => (await readdir(path.join(dir, "data"))).filter((f) => f.startsWith("tasks.json.damaged-"));

describe("data store", () => {
  it("recovers a damaged table from its backup and keeps the damaged file", async () => {
    const store = createDataStore(dir);
    await store.run(insert("one"));
    await store.run(insert("two"));
    await writeFile(file, "\0\0\0");
    expect(await names(createDataStore(dir))).toEqual(["one"]);
    expect(await kept()).toHaveLength(1);
    expect(JSON.parse(await readFile(file, "utf-8"))).toHaveLength(1);
  });

  it("uses the backup when the table file is gone", async () => {
    const store = createDataStore(dir);
    await store.run(insert("one"));
    await store.run(insert("two"));
    await rm(file);
    expect(await names(store)).toEqual(["one"]);
  });

  it("reports a damaged table without a backup once, then works again", async () => {
    await mkdir(path.join(dir, "data"));
    await writeFile(file, "{not json");
    const store = createDataStore(dir);
    await expect(names(store)).rejects.toThrow(/tasks\.json was damaged .*damaged-\d+/);
    expect(await names(store)).toEqual([]);
    await store.run(insert("new"));
    expect(await names(store)).toEqual(["new"]);
    expect(await readFile(path.join(dir, "data", (await kept())[0]), "utf-8")).toBe("{not json");
  });
});
