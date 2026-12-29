import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createMailCache } from "./cache";
import type { FetchedMessage } from "./types";

const msg = (messageId: string, receivedAt = "2026-12-05T00:00:00Z"): FetchedMessage => ({ messageId, from: "Shop", fromAddress: "a@example.com", subject: "s", snippet: "s", receivedAt, url: "https://example.com" });
const dir = () => mkdtempSync(path.join(tmpdir(), "mail-cache-"));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("mail cache", () => {
  it("lets go of saved mail when idle and reads it back from the file", async () => {
    const root = dir();
    const cache = createMailCache(root, 5);
    await cache.merge("a", [msg("1")]);
    await cache.prune(["a"], 0);
    await wait(30);
    writeFileSync(path.join(root, "mail-cache.json"), JSON.stringify({ accounts: { a: [msg("1"), msg("2")] } }));
    expect((await cache.messages("a")).map((m) => m.messageId)).toEqual(["1", "2"]);
  });

  it("keeps mail that is not saved yet", async () => {
    const cache = createMailCache(dir(), 5);
    await cache.merge("a", [msg("1")]);
    await wait(30);
    expect(await cache.messages("a")).toHaveLength(1);
  });

  it("does not write the file again when nothing changed", async () => {
    const root = dir();
    const file = path.join(root, "mail-cache.json");
    const cache = createMailCache(root);
    await cache.merge("a", [msg("1")]);
    await cache.prune(["a"], 0);
    rmSync(file);
    await cache.merge("a", [msg("1")]);
    await cache.prune(["a"], 0);
    expect(readdirSync(root)).toEqual([]);
    await cache.merge("a", [msg("2")]);
    await cache.prune(["a"], 0);
    expect(JSON.parse(readFileSync(file, "utf-8")).accounts.a).toHaveLength(2);
  });

  it("keeps a copy of a damaged file", async () => {
    const root = dir();
    writeFileSync(path.join(root, "mail-cache.json"), "{oops");
    expect(await createMailCache(root).messages("a")).toEqual([]);
    expect(readdirSync(root).some((name) => name.startsWith("mail-cache.json.damaged-"))).toBe(true);
  });
});
