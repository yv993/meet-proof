import { describe, expect, it } from 'vitest';
import { hasExif, sniffImage } from '@/lib/image';

const SOI = [0xff, 0xd8];
const seg = (marker: number, payload: number[]) => [0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const EXIF_APP1 = seg(0xe1, [...ascii('Exif'), 0, 0, ...ascii('MM'), 0, 42, 0, 0, 0, 8]);
const JFIF_APP0 = seg(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const SOS = [0xff, 0xda, 0, 2];

describe('sniffImage', () => {
  it('recognises jpeg, png and webp by their bytes, not their name', () => {
    expect(sniffImage(new Uint8Array([...SOI, 0xff, 0xe0]))).toBe('jpg');
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffImage(new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')]))).toBe('webp');
  });
  it('rejects anything else, e.g. an HTML file renamed to .jpg', () => {
    expect(sniffImage(new Uint8Array(ascii('<html><script>')))).toBeNull();
  });
});

describe('hasExif', () => {
  it('finds an EXIF block (where GPS lives) in a JPEG', () => {
    expect(hasExif(new Uint8Array([...SOI, ...JFIF_APP0, ...EXIF_APP1, ...SOS]))).toBe(true);
  });
  it('passes a clean JPEG (what the browser canvas re-encode produces)', () => {
    expect(hasExif(new Uint8Array([...SOI, ...JFIF_APP0, ...SOS]))).toBe(false);
  });
  it('ignores "Exif" text that appears after the image data starts', () => {
    expect(hasExif(new Uint8Array([...SOI, ...JFIF_APP0, ...SOS, ...ascii('Exif')]))).toBe(false);
  });
  it('finds an eXIf chunk in a PNG', () => {
    const chunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...ascii(type), ...data, 0, 0, 0, 0];
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', Array(13).fill(0)), ...chunk('eXIf', [1, 2]), ...chunk('IEND', [])];
    expect(hasExif(new Uint8Array(png))).toBe(true);
  });
  it('finds an EXIF chunk in a WebP', () => {
    const webp = [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8X'), 10, 0, 0, 0, ...Array(10).fill(0), ...ascii('EXIF'), 2, 0, 0, 0, 1, 2];
    expect(hasExif(new Uint8Array(webp))).toBe(true);
  });
});
