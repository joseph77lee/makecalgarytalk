/**
 * market-photo-clean (requirement v2.34 §13.3): run every 5 minutes by the database scheduler
 * (pg_cron + pg_net, docs/launch.md). Deletes the files of photos whose rows are gone: a removed
 * listing, a deleted account, 30 days after a listing closed. Files that fail stay queued.
 *
 * Called with the header `x-photo-clean-secret: <PHOTO_CLEAN_SECRET>` (function secret).
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  const secret = Deno.env.get('PHOTO_CLEAN_SECRET');
  if (!secret || req.headers.get('x-photo-clean-secret') !== secret) return new Response('forbidden', { status: 403 });
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data, error } = await db.rpc('market_photo_trash', { batch: 200 });
    if (error) throw new Error(error.message);
    const ids = data as string[];
    if (ids.length) {
      const { error: failed } = await db.storage.from('market-photos').remove(ids.flatMap((id) => [`${id}.jpg`, `${id}-s.jpg`]));
      if (failed) throw failed;
      const { error: kept } = await db.rpc('market_photo_trashed', { photo_ids: ids });
      if (kept) throw new Error(kept.message);
    }
    return Response.json({ ok: true, deleted: ids.length });
  } catch (e) {
    console.error('market-photo-clean failed', e instanceof Error ? e.message : String(e));
    return Response.json({ ok: false }, { status: 502 });
  }
});
