// Browsers' canvas.toBlob('image/jpeg') writes no real DPI (JFIF density 1:1, no units),
// so a "for print" image would print at the wrong size. We patch the JFIF APP0 header.
//
// APP0 layout: FF E0 | len(2)=16 | "JFIF\0" | version(2) | units(1) | Xdensity(2) | Ydensity(2) | Xthumb | Ythumb

const SOI = [0xff, 0xd8];
const JFIF_ID = [0x4a, 0x46, 0x49, 0x46, 0x00];
const UNITS_DPI = 1;

function isJfifApp0(b: Uint8Array): boolean {
  return b[2] === 0xff && b[3] === 0xe0 && JFIF_ID.every((v, i) => b[6 + i] === v);
}

export function readJfifDensity(bytes: Uint8Array): { units: number; x: number; y: number } | null {
  if (bytes.length < 20 || !isJfifApp0(bytes)) return null;
  return { units: bytes[13]!, x: (bytes[14]! << 8) | bytes[15]!, y: (bytes[16]! << 8) | bytes[17]! };
}

/** Returns a copy of the JPEG with its density set to `dpi` (an APP0 is added if missing). */
export function setJfifDensity(bytes: Uint8Array, dpi: number): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== SOI[0] || bytes[1] !== SOI[1]) throw new Error('Not a JPEG');
  const d = Math.max(1, Math.min(0xffff, Math.round(dpi)));

  if (bytes.length >= 20 && isJfifApp0(bytes)) {
    const out = bytes.slice();
    out[13] = UNITS_DPI;
    out[14] = d >> 8;
    out[15] = d & 0xff;
    out[16] = d >> 8;
    out[17] = d & 0xff;
    return out;
  }

  const app0 = new Uint8Array([0xff, 0xe0, 0x00, 0x10, ...JFIF_ID, 0x01, 0x01, UNITS_DPI, d >> 8, d & 0xff, d >> 8, d & 0xff, 0x00, 0x00]);
  const out = new Uint8Array(bytes.length + app0.length);
  out.set(bytes.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(bytes.subarray(2), 2 + app0.length);
  return out;
}
