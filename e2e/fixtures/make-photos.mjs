// Builds the test photos: a plain JPEG (from ffmpeg) with a real EXIF block injected after SOI,
// holding a GPS IFD with Yerevan's coordinates. Like a phone photo that would leak where it was taken.
import { readFileSync, writeFileSync } from 'node:fs';

function exifWithGps() {
  // TIFF, big-endian. IFD0: 1 entry (GPSInfo pointer). GPS IFD: LatitudeRef, Latitude, LongitudeRef, Longitude.
  const b = [];
  const u16 = (v) => b.push((v >> 8) & 255, v & 255);
  const u32 = (v) => b.push((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255);
  b.push(0x4d, 0x4d); u16(42); u32(8);                // header, IFD0 at 8
  u16(1); u16(0x8825); u16(4); u32(1); u32(26); u32(0); // IFD0: GPSInfo -> 26, next IFD = 0
  const gpsStart = 26, entries = 4, dataStart = gpsStart + 2 + entries * 12 + 4;
  u16(entries);
  u16(1); u16(2); u32(2); b.push(0x4e, 0, 0, 0);       // GPSLatitudeRef "N"
  u16(2); u16(5); u32(3); u32(dataStart);              // GPSLatitude, 3 rationals
  u16(3); u16(2); u32(2); b.push(0x45, 0, 0, 0);       // GPSLongitudeRef "E"
  u16(4); u16(5); u32(3); u32(dataStart + 24);         // GPSLongitude
  u32(0);
  for (const [n, d] of [[40, 1], [10, 1], [3100, 100], [44, 1], [30, 1], [5400, 100]]) { u32(n); u32(d); }
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...b];  // "Exif\0\0" + TIFF
  const len = payload.length + 2;
  return Buffer.from([0xff, 0xe1, len >> 8, len & 255, ...payload]);
}

for (const n of ['a', 'b']) {
  const base = readFileSync(new URL(`base-${n}.jpg`, import.meta.url));
  const out = Buffer.concat([base.subarray(0, 2), exifWithGps(), base.subarray(2)]);
  writeFileSync(new URL(`photo-${n}-with-gps.jpg`, import.meta.url), out);
}
console.log('photos with GPS EXIF written');
