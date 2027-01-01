/**
 * Vault logic shared by the Node middleware (server/obsidian/vault.ts) and
 * the desktop app's native vault (src/lib/native/vaultNative.ts): note parsing,
 * search, tag handling, and quick-add formatting.
 *
 * Pure string work only. No `node:*` imports, no `@/` alias (the server
 * imports this by relative path), and no filesystem access — callers own I/O.
 */

export * from "./vaultNote";
export * from "./vaultSearch";
export * from "./vaultEdit";
