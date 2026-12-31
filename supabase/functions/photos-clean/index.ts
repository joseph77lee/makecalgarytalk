/**
 * photos-clean (requirement v2.35 §7.2, §13.3): run every 5 minutes by the database scheduler
 * (pg_cron + pg_net, docs/launch.md). Deletes the files of photos whose rows are gone: a removed
 * listing or post, a deleted account, 30 days after a listing closed. Files that fail stay queued.
 *
 * Called with the header `x-photo-clean-secret: <PHOTO_CLEAN_SECRET>` (function secret).
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  const secret = Deno.env.get('PHOTO_CLEAN_SECRET');
  if (!secret || req.headers.get('x-photo-clean-secret') !== secret) return new Response('forbidden', { status: 403 });
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data, error } = await db.rpc('photos_trash', { batch: 200 });
    if (error) throw new Error(error.message);
    const ids = data as string[];
    if (ids.length) {
      const { error: failed } = await db.storage.from('photos').remove(ids.flatMap((id) => [`${id}.jpg`, `${id}-s.jpg`]));
      if (failed) throw failed;
      const { error: kept } = await db.rpc('photos_trashed', { photo_ids: ids });
      if (kept) throw new Error(kept.message);
    }
    return Response.json({ ok: true, deleted: ids.length });
  } catch (e) {
    console.error('photos-clean failed', e instanceof Error ? e.message : String(e));
    return Response.json({ ok: false }, { status: 502 });
  }
});
