/**
 * notify-send (requirement.md v2.6 §14): run every 5 minutes by the database scheduler (pg_cron +
 * pg_net, docs/launch.md). Claims the due emails from the notify outbox (the database applies the
 * per-kind settings and the 3-a-day cap), sends each through the transactional email service over
 * SMTP, and reports every result back so failures retry and then give up.
 *
 * Called with the header `x-notify-secret: <NOTIFY_SECRET>` (function secret).
 * Secrets: NOTIFY_SECRET, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE ("true" for 465),
 * MAIL_FROM ("MakeCalgaryTalk <hello@makecalgarytalk.com>"), SITE_URL. Locally SMTP goes to Mailpit
 * (host `inbucket`, port 1025, no auth).
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';
import { compose, type Queued } from './compose.ts';

Deno.serve(async (req) => {
  const secret = Deno.env.get('NOTIFY_SECRET');
  if (!secret || req.headers.get('x-notify-secret') !== secret) return new Response('forbidden', { status: 403 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const user = Deno.env.get('SMTP_USER');
  const transport = nodemailer.createTransport({
    host: Deno.env.get('SMTP_HOST') ?? 'inbucket',
    port: Number(Deno.env.get('SMTP_PORT') ?? '1025'),
    secure: Deno.env.get('SMTP_SECURE') === 'true',
    auth: user ? { user, pass: Deno.env.get('SMTP_PASS') ?? '' } : undefined,
  });
  const from = Deno.env.get('MAIL_FROM') ?? 'MakeCalgaryTalk <hello@makecalgarytalk.com>';
  const site = Deno.env.get('SITE_URL') ?? 'https://makecalgarytalk.com';
  const api = Deno.env.get('SUPABASE_URL')!;
  const { data, error } = await db.rpc('notify_claim', { max_count: 20 });
  if (error) return Response.json({ ok: false, error: error.message }, { status: 502 });
  const queued = (data ?? []) as Queued[];
  let sent = 0;
  for (const q of queued) {
    try {
      const mail = compose(q, site, api);
      await transport.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, headers: mail.headers });
      await db.rpc('notify_done', { outbox_id: q.id, ok: true });
      sent++;
    } catch (e) {
      // The address never goes to the log; only the outbox id and the error.
      console.error('notify-send failed', q.id, e instanceof Error ? e.message : String(e));
      await db.rpc('notify_done', { outbox_id: q.id, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return Response.json({ ok: true, claimed: queued.length, sent });
});
