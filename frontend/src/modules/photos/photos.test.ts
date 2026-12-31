import { describe, expect, it } from 'vitest';
import { checkPhoto, cleanJpeg } from '../../../../supabase/functions/photos-upload/jpeg.ts';
import { fitSize, photoHint } from './photos';

const seg = (marker: number, ...data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const frame = (w: number, h: number, marker = 0xc0) => seg(marker, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0);
const scan = [...seg(0xda, 1, 1, 0, 0, 63, 0), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];
const GPS = 'GPSLatitude 51.04';
const jpeg = (w = 640, h = 480) =>
  new Uint8Array([
    0xff, 0xd8,
    ...seg(0xe0, ...text('JFIF')),
    ...seg(0xe1, ...text('Exif ' + GPS)),
    ...seg(0xfe, ...text('made by Ann')),
    ...seg(0xdb, 0, 1, 2),
    ...frame(w, h),
    ...seg(0xc4, 0, 1),
    ...scan,
    0xff, 0xd9,
    ...text('MotionPhoto ' + GPS),
  ]);
const str = (b: Uint8Array) => String.fromCharCode(...b);

describe('cleanJpeg', () => {
  it('drops the place, comments and anything after the picture, and keeps the picture', () => {
    const out = cleanJpeg(jpeg());
    expect([out.width, out.height]).toEqual([640, 480]);
    expect(str(out.bytes)).not.toMatch(/GPS|Exif|JFIF|Ann|Motion/);
    expect([...out.bytes]).toEqual([0xff, 0xd8, ...seg(0xdb, 0, 1, 2), ...frame(640, 480), ...seg(0xc4, 0, 1), ...scan, 0xff, 0xd9]);
    expect(cleanJpeg(out.bytes).bytes).toEqual(out.bytes);
  });
  it('drops metadata hidden between the scans of a progressive picture', () => {
    const src = new Uint8Array([0xff, 0xd8, ...frame(10, 10, 0xc2), ...scan, ...seg(0xe1, ...text(GPS)), ...scan, 0xff, 0xd9]);
    expect(str(cleanJpeg(src).bytes)).not.toContain('GPS');
  });
  it('refuses other files, cut-off files and files without a picture', () => {
    const ok = jpeg();
    for (const b of [
      new Uint8Array(),
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]),
      new Uint8Array(text('<svg onload=alert(1)>')),
      ok.subarray(0, 40),
      new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      new Uint8Array([0xff, 0xd8, ...frame(10, 10), 0xff, 0xd9]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2]),
    ])
      expect(() => cleanJpeg(b)).toThrow('not a photo we can use');
  });
  it('limits the size in pixels and bytes', () => {
    expect(checkPhoto(jpeg(1600, 1200), 'photo').width).toBe(1600);
    expect(() => checkPhoto(jpeg(1601, 1200), 'photo')).toThrow('too big');
    expect(() => checkPhoto(jpeg(640, 480), 'small')).toThrow('too big');
    expect(() => checkPhoto(new Uint8Array(800_001), 'photo')).toThrow('too big');
  });
});

describe('photos of a new listing or post', () => {
  it('fits the longer side and never enlarges', () => {
    expect(fitSize(4032, 3024, 1280)).toEqual({ w: 1280, h: 960 });
    expect(fitSize(3024, 4032, 1280)).toEqual({ w: 960, h: 1280 });
    expect(fitSize(300, 200, 1280)).toEqual({ w: 300, h: 200 });
    expect(fitSize(20000, 3, 1280)).toEqual({ w: 1280, h: 1 });
  });
  it('says what posting waits for', () => {
    expect(photoHint([])).toBeNull();
    expect(photoHint(['ready', 'ready'])).toBeNull();
    expect(photoHint(['failed', 'uploading'])).toBe('Adding your photos…');
    expect(photoHint(['ready', 'failed'])).toMatch(/^One photo/);
    expect(photoHint(['failed', 'failed'])).toMatch(/^2 photos/);
  });
});
