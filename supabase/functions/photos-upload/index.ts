/**
 * photos-upload (requirement v2.35 §7.2, §13.3): a resident uploads one photo for a listing or a post.
 * The database decides whether they may (`market_photo_begin` or `talk_photo_begin`, as the
 * resident); this function checks both files, removes their metadata and stores them under the
 * photo's random id.
 * Body: form data with `for` (`listing` or `post`), `photo` (up to 1600 px) and `small` (up to
 * 480 px), both JPEG.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { checkPhoto, LIMITS, type CleanJpeg } from './jpeg.ts';

const BEGIN: Record<string, string> = { listing: 'market_photo_begin', post: 'talk_photo_begin' };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'sign in first' }, 401);
  if (Number(req.headers.get('content-length') ?? 0) > LIMITS.photo.bytes + LIMITS.small.bytes + 10_000) return json({ error: 'this photo is too big' }, 413);
  let photo: CleanJpeg, small: CleanJpeg, begin: string;
  try {
    const form = await req.formData();
    const kind = String(form.get('for'));
    if (!Object.hasOwn(BEGIN, kind)) throw new Error('bad request');
    begin = BEGIN[kind]!;
    const read = async (k: 'photo' | 'small') => {
      const f = form.get(k);
      if (!(f instanceof File)) throw new Error('not a photo we can use');
      return checkPhoto(new Uint8Array(await f.arrayBuffer()), k);
    };
    photo = await read('photo');
    small = await read('small');
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'bad request' }, 400);
  }
  const url = Deno.env.get('SUPABASE_URL')!;
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: id, error } = await asUser.rpc(begin);
  if (error || typeof id !== 'string') return json({ error: error?.message ?? 'Could not add the photo.' }, 400);
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  try {
    const bucket = service.storage.from('photos');
    // A photo never changes, but it can be deleted: caches forget it after an hour.
    const opts = { contentType: 'image/jpeg', cacheControl: '3600' };
    for (const [name, file] of [[`${id}.jpg`, photo], [`${id}-s.jpg`, small]] as const) {
      const { error: failed } = await bucket.upload(name, file.bytes, opts);
      if (failed) throw failed;
    }
    const { error: unready } = await service.rpc('photos_ready', { photo_id: id });
    if (unready) throw new Error(unready.message);
    return json({ id });
  } catch (e) {
    // The row without a stored file is deleted after a day with whatever was stored.
    console.error('photos-upload failed', e instanceof Error ? e.message : String(e));
    return json({ error: 'Could not store the photo. Try again in a moment.' }, 502);
  }
});
