/**
 * Photos on listings and posts (requirement v2.35 §7.2, §13.3): made smaller in the browser before the upload. Drawing
 * them again also drops everything the camera wrote into the file (place, time); the server removes
 * it once more (supabase/functions/photos-upload).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const MAX_PHOTOS = 4;
/** What a photo is for; the server checks who may add one. */
export type PhotoKind = 'listing' | 'post';
const UNREADABLE = 'This photo could not be opened. Try a JPG or PNG.';

/** The file itself is the problem, so trying it again cannot help. */
export class UnusablePhoto extends Error {}

/** The size that fits in `side` × `side`, never larger than the original. */
export function fitSize(w: number, h: number, side: number): { w: number; h: number } {
  const k = Math.min(1, side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Why posting waits for the photos, or null. */
export function photoHint(states: readonly ('uploading' | 'ready' | 'failed')[]): string | null {
  if (states.includes('uploading')) return 'Adding your photos…';
  const failed = states.filter((s) => s === 'failed').length;
  if (failed) return failed === 1 ? 'One photo was not added. Tap it to try again, or remove it.' : `${failed} photos were not added. Tap them to try again, or remove them.`;
  return null;
}

export function photoUrl(client: SupabaseClient, id: string, small = false): string {
  return client.storage.from('photos').getPublicUrl(`${id}${small ? '-s' : ''}.jpg`).data.publicUrl;
}

async function toJpeg(img: HTMLImageElement, side: number, maxBytes: number): Promise<Blob> {
  const { w, h } = fitSize(img.naturalWidth, img.naturalHeight, side);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new UnusablePhoto(UNREADABLE);
  ctx.fillStyle = '#fff'; // a see-through PNG would turn black
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  for (const quality of [0.82, 0.68, 0.5]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (blob && blob.size <= maxBytes) return blob;
  }
  throw new UnusablePhoto('This photo is too detailed to add. Try another one.');
}

/** Shrinks a photo, uploads it and returns its id, to post it with. */
export async function uploadPhoto(client: SupabaseClient, kind: PhotoKind, file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  const form = new FormData();
  form.append('for', kind);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new UnusablePhoto(UNREADABLE);
    });
    form.append('photo', await toJpeg(img, 1280, 780_000), 'photo.jpg');
    form.append('small', await toJpeg(img, 320, 115_000), 'small.jpg');
  } finally {
    URL.revokeObjectURL(url);
  }
  const { data, error } = await client.functions.invoke<{ id?: string }>('photos-upload', { body: form });
  if (error) {
    const context = (error as { context?: unknown }).context;
    const said = context instanceof Response ? ((await context.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(said?.error ?? 'Could not add the photo. Check your connection and try again.');
  }
  if (typeof data?.id !== 'string') throw new Error('Could not add the photo. Try again.');
  return data.id;
}
