/**
 * weather-sync (requirement.md v2.3 §15.2): run every 30 minutes by the database scheduler
 * (pg_cron + pg_net, see PLAN.md M8 handoff). Fetches Calgary's current conditions from ECCC and
 * records them with public.weather_record (service role). On any failure nothing is stored, so the
 * map keeps the last weather (and falls back to the season default after 3 hours).
 *
 * Called with the header `x-weather-sync-secret: <WEATHER_SYNC_SECRET>` (function secret), so
 * only the scheduler can trigger the external call.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { ECCC_URL, parseCityPage } from './parse.ts';

Deno.serve(async (req) => {
  const secret = Deno.env.get('WEATHER_SYNC_SECRET');
  if (!secret || req.headers.get('x-weather-sync-secret') !== secret) return new Response('forbidden', { status: 403 });
  try {
    const res = await fetch(ECCC_URL, { headers: { 'User-Agent': 'calgary-weather-sync/1.0' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`eccc: HTTP ${res.status}`);
    const obs = parseCityPage(await res.json());
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data, error } = await db.rpc('weather_record', {
      observed_at: obs.observedAt,
      condition: obs.condition,
      temp_c: obs.tempC,
      wind_bearing: obs.windBearing,
      wind_kmh: obs.windKmh,
    });
    if (error) throw new Error(`record: ${error.message}`);
    return Response.json({ ok: true, observation: obs, result: data });
  } catch (e) {
    console.error('weather-sync failed', e instanceof Error ? e.message : e);
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
});
