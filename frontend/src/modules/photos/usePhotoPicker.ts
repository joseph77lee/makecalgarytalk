import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { MAX_PHOTOS, photoUrl, UnusablePhoto, uploadPhoto, type PhotoKind } from './photos';

export interface PickedPhoto {
  key: number;
  /** Missing for a photo the post already has. */
  file?: File;
  /** The photo on this device, shown while it uploads. */
  preview: string;
  state: 'uploading' | 'ready' | 'failed';
  id?: string;
}

/** The photos of a listing or post being written (`existing`: those it already has); each uploads as soon as it is picked. */
export function usePhotoPicker(client: SupabaseClient, kind: PhotoKind, existing: string[] = []) {
  const [photos, setPhotos] = useState<PickedPhoto[]>(() =>
    existing.map((id, i) => ({ key: -1 - i, preview: photoUrl(client, id, true), state: 'ready', id })),
  );
  const nextKey = useRef(0);
  const previews = useRef<string[]>([]);
  useEffect(() => {
    const made = previews.current;
    return () => made.forEach((p) => URL.revokeObjectURL(p));
  }, []);

  const remove = (key: number) => setPhotos((all) => all.filter((p) => p.key !== key));
  const send = (p: PickedPhoto) => {
    if (!p.file) return;
    const put = (change: Partial<PickedPhoto>) => setPhotos((all) => all.map((x) => (x.key === p.key ? { ...x, ...change } : x)));
    put({ state: 'uploading' });
    uploadPhoto(client, kind, p.file)
      .then((id) => put({ state: 'ready', id }))
      .catch((e) => {
        if (e instanceof UnusablePhoto) remove(p.key);
        else put({ state: 'failed' });
        showToast(errorMessage(e), 'error');
      });
  };
  const add = (files: File[]) => {
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) showToast(`A ${kind} has up to ${MAX_PHOTOS} photos.`);
    const picked = files.slice(0, room).map((file): PickedPhoto => {
      const preview = URL.createObjectURL(file);
      previews.current.push(preview);
      return { key: nextKey.current++, file, preview, state: 'uploading' };
    });
    setPhotos((all) => [...all, ...picked]);
    picked.forEach(send);
  };
  return { photos, add, remove, retry: send };
}
