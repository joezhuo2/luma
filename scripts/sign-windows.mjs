// Code-signs one Windows binary. Tauri runs this for every executable it
// bundles (the app, the luna-api sidecar and the NSIS installer) through
// `bundle.windows.signCommand` in src-tauri/tauri.bundle.conf.json, passing
// the file path as the only argument. The working directory is src-tauri.
//
// With no certificate configured it prints a note and succeeds, so builds
// keep working unsigned (SmartScreen will say "unknown publisher"). Configure
// one of:
//
//   CRYSTAL_SIGN_THUMBPRINT   SHA-1 thumbprint of a code-signing certificate in
//                             the Windows certificate store (a hardware token
//                             or cloud HSM shows up there too).
//   CRYSTAL_SIGN_PFX          Path to a .pfx file, with its password in
//                             CRYSTAL_SIGN_PFX_PASSWORD.
//   CRYSTAL_SIGN_ENDPOINT     Azure Artifact Signing, with CRYSTAL_SIGN_ACCOUNT
//                             and CRYSTAL_SIGN_PROFILE. Needs the ArtifactSigning
//                             PowerShell module and an Azure login (az login).
//
// Optional:
//   CRYSTAL_SIGN_TIMESTAMP_URL  RFC 3161 server (default DigiCert's).
//   CRYSTAL_SIGN_LOG          File that gets the output of a failed Azure signing,
//                             which Tauri does not print.
//   CRYSTAL_SIGN_REQUIRED=1     Fail instead of skipping when unconfigured.
//   SIGNTOOL                    Full path to signtool.exe, when it is not on
//                               PATH or in the Windows SDK's default folder.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const file = process.argv[2];
if (!file) {
  console.error("sign-windows: no file to sign");
  process.exit(1);
}

const thumbprint = process.env.CRYSTAL_SIGN_THUMBPRINT?.replace(/\s/g, "");
const pfx = process.env.CRYSTAL_SIGN_PFX;
const azure = process.env.CRYSTAL_SIGN_ENDPOINT;
const timestampUrl = process.env.CRYSTAL_SIGN_TIMESTAMP_URL || "http://timestamp.digicert.com";

if (!thumbprint && !pfx && !azure) {
  if (process.env.CRYSTAL_SIGN_REQUIRED === "1") {
    console.error("sign-windows: CRYSTAL_SIGN_REQUIRED is set but no certificate is configured");
    process.exit(1);
  }
  console.log(`sign-windows: no certificate configured, leaving ${file} unsigned`);
  process.exit(0);
}

if (azure) {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "Invoke-ArtifactSigning -Endpoint $env:CRYSTAL_SIGN_ENDPOINT -CodeSigningAccountName $env:CRYSTAL_SIGN_ACCOUNT -CertificateProfileName $env:CRYSTAL_SIGN_PROFILE -Files $env:CRYSTAL_SIGN_FILE -FileDigest SHA256 -TimestampRfc3161 http://timestamp.acs.microsoft.com -TimestampDigest SHA256 -ExcludeWorkloadIdentityCredential -ExcludeManagedIdentityCredential",
  ].join("; ");
  const signed = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", command], {
    encoding: "utf8",
    env: { ...process.env, CRYSTAL_SIGN_FILE: resolve(file) },
  });
  const output = `${signed.stdout ?? ""}${signed.stderr ?? ""}${signed.error ?? ""}`;
  console.log(output);
  if (signed.status !== 0 && process.env.CRYSTAL_SIGN_LOG) appendFileSync(process.env.CRYSTAL_SIGN_LOG, `${file}\n${output}\n`);
  process.exit(signed.status ?? 1);
}

/** signtool.exe from SIGNTOOL, PATH, or the newest Windows 10/11 SDK. */
function findSigntool() {
  if (process.env.SIGNTOOL) return process.env.SIGNTOOL;
  const onPath = spawnSync("where", ["signtool.exe"], { encoding: "utf8" });
  if (onPath.status === 0) return onPath.stdout.split(/\r?\n/)[0].trim();
  const kits = join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Windows Kits", "10", "bin");
  const versions = existsSync(kits)
    ? readdirSync(kits)
        .filter((name) => /^10\.\d+\.\d+\.\d+$/.test(name))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .reverse()
    : [];
  for (const version of versions) {
    const candidate = join(kits, version, "x64", "signtool.exe");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const signtool = findSigntool();
if (!signtool) {
  console.error("sign-windows: signtool.exe not found. Install the Windows SDK or set SIGNTOOL.");
  process.exit(1);
}

const identity = thumbprint ? ["/sha1", thumbprint] : ["/f", pfx, ...(process.env.CRYSTAL_SIGN_PFX_PASSWORD ? ["/p", process.env.CRYSTAL_SIGN_PFX_PASSWORD] : [])];
const result = spawnSync(signtool, ["sign", ...identity, "/fd", "sha256", "/tr", timestampUrl, "/td", "sha256", file], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
