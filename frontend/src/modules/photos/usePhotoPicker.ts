import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { MAX_PHOTOS, UnusablePhoto, uploadPhoto, type PhotoKind } from './photos';

export interface PickedPhoto {
  key: number;
  file: File;
  /** The photo on this device, shown while it uploads. */
  preview: string;
  state: 'uploading' | 'ready' | 'failed';
  id?: string;
}

/** The photos of a new listing or post; each uploads as soon as it is picked. */
export function usePhotoPicker(client: SupabaseClient, kind: PhotoKind) {
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const nextKey = useRef(0);
  const previews = useRef<string[]>([]);
  useEffect(() => {
    const made = previews.current;
    return () => made.forEach((p) => URL.revokeObjectURL(p));
  }, []);

  const remove = (key: number) => setPhotos((all) => all.filter((p) => p.key !== key));
  const send = (p: PickedPhoto) => {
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
