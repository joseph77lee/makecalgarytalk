/**
 * Listing photos: checks that a file really is a JPEG and rebuilds it from its picture parts only
 * (requirement v2.34 §13.3). Everything a camera or an editor adds is left out: EXIF with the place
 * and time, XMP, thumbnails, comments, and anything after the end of the picture.
 */
export interface CleanJpeg {
  bytes: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

/** Throws when the file is not a complete JPEG. */
export function cleanJpeg(src: Uint8Array): CleanJpeg {
  const bad = (): never => {
    throw new Error('not a photo we can use');
  };
  if (src.length < 4 || src[0] !== 0xff || src[1] !== 0xd8) bad();
  const parts: Uint8Array[] = [src.subarray(0, 2)];
  let i = 2;
  let width = 0;
  let height = 0;
  let scanned = false;
  for (;;) {
    if (i + 1 >= src.length || src[i] !== 0xff) bad();
    while (src[i + 1] === 0xff) i++; // fill bytes
    const marker = src[i + 1];
    if (marker === undefined) bad();
    if (marker === 0xd9) break; // end of picture
    const length = ((src[i + 2] ?? 0) << 8) | (src[i + 3] ?? 0);
    const end = i + 2 + length;
    if (length < 2 || end > src.length) bad();
    // Frame header: the size of the picture. C4, C8 and CC are tables, not frames.
    if (marker! >= 0xc0 && marker! <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 8 || width) bad();
      height = (src[i + 5]! << 8) | src[i + 6]!;
      width = (src[i + 7]! << 8) | src[i + 8]!;
    }
    const metadata = (marker! >= 0xe0 && marker! <= 0xef) || marker === 0xfe;
    if (!metadata) parts.push(src.subarray(i, end));
    i = end;
    if (marker === 0xda) {
      // Picture data runs to the next marker that is not a stuffed zero or a restart.
      const from = i;
      while (i + 1 < src.length && !(src[i] === 0xff && src[i + 1] !== 0 && !(src[i + 1]! >= 0xd0 && src[i + 1]! <= 0xd7))) i++;
      parts.push(src.subarray(from, i));
      scanned = true;
    }
  }
  if (!scanned || !width || !height) bad();
  parts.push(new Uint8Array([0xff, 0xd9]));
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return { bytes, width, height };
}

/** The two sizes the app sends: the photo and a small one for lists. */
export const LIMITS = {
  photo: { side: 1600, bytes: 800_000 },
  small: { side: 480, bytes: 120_000 },
} as const;

export function checkPhoto(src: Uint8Array, kind: keyof typeof LIMITS): CleanJpeg {
  if (src.length > LIMITS[kind].bytes) throw new Error('this photo is too big');
  const clean = cleanJpeg(src);
  if (Math.max(clean.width, clean.height) > LIMITS[kind].side) throw new Error('this photo is too big');
  return clean;
}
