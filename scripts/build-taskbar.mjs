import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { targetTriple } from "./target-triple.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const crate = path.join(root, "src-taskbar");
const binDir = path.join(root, "src-tauri", "binaries");
const triple = targetTriple();

execFileSync("cargo", ["build", "--release", "--locked", "--target", triple], { cwd: crate, stdio: "inherit" });
mkdirSync(binDir, { recursive: true });
copyFileSync(path.join(crate, "target", triple, "release", "luna-bar.exe"), path.join(binDir, `luna-bar-${triple}.exe`));
console.log(`[taskbar] luna-bar-${triple}.exe`);
