// Server-side guard for uploaded photos: what the bytes really are, and whether they still carry EXIF
// (GPS!). The browser strips EXIF by re-encoding; this check catches a client that skipped that step.

export type ImageKind = 'jpg' | 'png' | 'webp';

export function sniffImage(b: Uint8Array): ImageKind | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'png';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  return null;
}

export function hasExif(b: Uint8Array): boolean {
  const kind = sniffImage(b);
  if (kind === 'jpg') return jpegHasExif(b);
  if (kind === 'png') return pngHasExif(b);
  if (kind === 'webp') return webpHasExif(b);
  return false;
}

function ascii(b: Uint8Array, start: number, len: number): string {
  let s = '';
  for (let i = start; i < start + len && i < b.length; i++) s += String.fromCharCode(b[i]!);
  return s;
}

function jpegHasExif(b: Uint8Array): boolean {
  let i = 2; // after SOI
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return false; // lost sync: not a marker
    const marker = b[i + 1]!;
    if (marker === 0xd9 || marker === 0xda) return false; // EOI or start of scan: no more metadata
    if (marker === 0xff) { i++; continue; } // fill byte
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (len < 2) return false;
    if (marker === 0xe1 && ascii(b, i + 4, 4) === 'Exif') return true; // APP1 "Exif\0\0"
    i += 2 + len;
  }
  return false;
}

function pngHasExif(b: Uint8Array): boolean {
  let i = 8;
  while (i + 8 <= b.length) {
    const len = ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
    const type = ascii(b, i + 4, 4);
    if (type === 'eXIf') return true;
    if (type === 'IEND') return false;
    i += 12 + len;
  }
  return false;
}

function webpHasExif(b: Uint8Array): boolean {
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const len = (b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24)) >>> 0;
    if (type === 'EXIF') return true;
    i += 8 + len + (len % 2);
  }
  return false;
}
