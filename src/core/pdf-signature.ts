const SIGNATURE = [0x25, 0x50, 0x44, 0x46]; // %PDF
/** Bytes to read from a file to check it with `hasPdfSignature`. */
export const SIGNATURE_WINDOW = 1024;

/** PDF readers accept the header anywhere in the first 1024 bytes. */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, SIGNATURE_WINDOW) - SIGNATURE.length;
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < SIGNATURE.length; j++) if (bytes[i + j] !== SIGNATURE[j]) continue outer;
    return true;
  }
  return false;
}
