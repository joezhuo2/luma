/** A 64-bit Windows exe without its code signature, which signtool refuses to replace once a blob is injected. */
export function unsigned(exe) {
  const optional = exe.readUInt32LE(0x3c) + 24;
  if (exe.readUInt16LE(optional) !== 0x20b) throw new Error("Not a 64-bit Windows exe");
  const entry = optional + 112 + 4 * 8;
  const start = exe.readUInt32LE(entry);
  if (!start) return exe;
  if (start + exe.readUInt32LE(entry + 4) !== exe.length) throw new Error("The signature is not at the end of the exe");
  const bare = Buffer.from(exe.subarray(0, start));
  bare.writeBigUInt64LE(0n, entry);
  return bare;
}
