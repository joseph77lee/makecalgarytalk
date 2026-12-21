# Launch guide (M16 Deploy & Playtest)

Steps that need the operator's own accounts. Claude Code does everything that runs from this
repository (linking, migrations, checks) once the accounts exist. Order matters.

Decisions (requirement.md v1.35): Supabase **Free** for the family/friends playtest, **Pro**
right before the public launch; hosting on **Cloudflare Pages** (domain already on Cloudflare);
contact **hello@makecalgarytalk.com**; own analytics in Supabase + Cloudflare Web Analytics.

## 1. Supabase project (operator)
1. supabase.com → New project. Name `makecalgarytalk`, region **Canada (Central)** — the Privacy
   Policy says data is hosted in Canada. Save the database password in a password manager.
2. Project Settings → API: copy the **Project URL** and the **publishable key** (`sb_publishable_…`).
   Never share the secret / service-role key with anyone (Claude Code does not need it).
3. In a terminal in this repo: `supabase login` (opens the browser), then tell Claude Code the
   project ref (the `xxxx` in `https://xxxx.supabase.co`).

## 2. Database (Claude Code)
- `supabase link --project-ref <ref>` (asks for the database password — the operator types it).
- `supabase db push` applies every migration (PostGIS, pg_cron, all modules). `seed.sql` is
  local only and is **not** pushed.
- Day-boundary check against production (tzdata must be 2026c+, Alberta permanent UTC-6):
  ```sql
  select common.calgary_day('2026-11-02 05:59:59+00') = '2026-11-01'
     and common.calgary_day('2027-03-14 12:00:00+00') = '2027-03-14'
     and common.calgary_day_start('2026-12-31') = '2026-12-31 06:00:00+00';  -- expect true
  ```

## 2-1. Realtime for live trade chat (operator + Claude Code; requirement v2.12 §19.4.4)
- Realtime is on by default in a Supabase project. Trade chat uses **private Broadcast** channels
  `market:user:<id>`; the migration `20261220110000_market_live_signals.sql` adds the receive policy
  on `realtime.messages` (each resident only their own channel; no client can broadcast).
- Dashboard → Realtime → Settings: turn **off "Allow public access"** so only private channels with
  RLS are allowed.
- Check after `db push` (expect the policy and both triggers):
  ```sql
  select polname from pg_policy where polrelid = 'realtime.messages'::regclass;   -- market_own_channel_receive
  select tgname from pg_trigger where tgname in ('market_message_live', 'market_trade_live');
  ```
- Free plan limits concurrent Realtime connections and messages per month; one connection per open
  app, one small message per trade change. Watch Dashboard → Reports → Realtime after launch.

## 2a. Weather sync (operator + Claude Code; PLAN.md M8)
- Deploy the function: `supabase functions deploy weather-sync` (its JWT check is off in
  `config.toml`; it only accepts its own secret header).
- Set its secret (operator types a long random value): `supabase secrets set WEATHER_SYNC_SECRET=<value>`.
- Schedule it every 30 minutes (SQL editor; enable the `pg_net` extension first). Keep the secret in
  Vault so it never sits in a migration or in git:
  ```sql
  select vault.create_secret('<the same value>', 'weather_sync_secret');
  select cron.schedule('weather-sync', '*/30 * * * *', $$
    select net.http_post(
      url := 'https://<project-ref>.supabase.co/functions/v1/weather-sync',
      headers := jsonb_build_object('x-weather-sync-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'weather_sync_secret')),
      timeout_milliseconds := 20000);
  $$);
  ```
- Check: `select * from public.weather_now();` shows a recent observation; if ECCC fails, the map
  keeps the last weather and falls back to the season default after 3 hours.

## 2b. Email notifications (operator + Claude Code; PLAN.md M12)
- Choose a transactional email service with SMTP (e.g. Resend, Postmark, Amazon SES) and verify the
  sending domain `makecalgarytalk.com` there (SPF and DKIM records in Cloudflare DNS). Do not use the
  Supabase Auth SMTP limit for these.
- Deploy: `supabase functions deploy notify-send` (JWT check off in `config.toml`; it accepts only
  its own secret header).
- Secrets (operator types the values; never in git):
  `supabase secrets set NOTIFY_SECRET=<long random> SMTP_HOST=<host> SMTP_PORT=465 SMTP_SECURE=true SMTP_USER=<user> SMTP_PASS=<password> MAIL_FROM="MakeCalgaryTalk <hello@makecalgarytalk.com>" SITE_URL=https://makecalgarytalk.com`
- Schedule every 5 minutes (SQL editor, `pg_net` enabled), secret in Vault:
  ```sql
  select vault.create_secret('<the same NOTIFY_SECRET>', 'notify_secret');
  select cron.schedule('notify-send', '*/5 * * * *', $$
    select net.http_post(
      url := 'https://<project-ref>.supabase.co/functions/v1/notify-send',
      headers := jsonb_build_object('x-notify-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret')),
      timeout_milliseconds := 30000);
  $$);
  ```
- Check: write in a test account's guestbook; within 5 minutes the email arrives;
  `select status, reason, count(*) from notify.outbox group by 1, 2;` shows `sent`.
- Locally: `supabase functions serve notify-send --env-file <file with NOTIFY_SECRET, SITE_URL,
  SMTP_HOST=inbucket, SMTP_PORT=1025>` and `curl -X POST -H "x-notify-secret: …"
  http://127.0.0.1:55421/functions/v1/notify-send`; mail shows at http://127.0.0.1:55424.

## 2c. Payments — Stripe (operator + Claude Code; PLAN.md M14)
- Stripe account for MakeCalgaryTalk; start in **test mode**. Settings → Tax: register for GST/HST
  in Canada (and Alberta has no PST); confirm the tax code `txcd_10000000` (electronically supplied
  services) used in `payments-checkout/session.ts` with an accountant, or change it there.
- Settings → Billing → Customer portal: turn it on (cancel subscriptions), and in Customer emails
  include the link to manage the subscription — the Terms tell monthly supporters to cancel there.
- Deploy: `supabase functions deploy payments-checkout payments-webhook` (the webhook's JWT check is
  off in `config.toml`; Stripe signs its calls).
- Webhook: Developers → Webhooks → add endpoint
  `https://<project-ref>.supabase.co/functions/v1/payments-webhook` with events
  `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`,
  `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
  `charge.refunded`. Copy its signing secret.
- Secrets: `supabase secrets set STRIPE_SECRET_KEY=<sk_test_… then sk_live_…> STRIPE_WEBHOOK_SECRET=<whsec_…> SITE_URL=https://makecalgarytalk.com`
- Test (test mode, card 4242 4242 4242 4242): one-time $3, monthly $3 (then cancel in the portal),
  each pack; resend one event from the Stripe dashboard and check nothing is recorded twice:
  `select product_key, amount_cents, status from payments.purchases order by created_at desc;`
  Refund a pack in the dashboard: its roof colours disappear.
- Set the monthly server cost for the "covered" bar: Home → Operator tools → Market → Server costs bar.

## 3. Auth settings (operator, Supabase dashboard → Authentication)
- **Sign In / Providers**: Anonymous sign-ins **on**; "Allow manual linking" **on**.
- **URL Configuration**: Site URL `https://makecalgarytalk.com`; redirect URLs
  `https://makecalgarytalk.com/**`, `https://*.makecalgarytalk.pages.dev/**`, `http://localhost:5173/**`.
- **Attack Protection**: CAPTCHA **Turnstile**, secret key from step 5.
- **Rate limits**: keep anonymous sign-ins at 30 per hour per IP (same as local).
- **Email (v1.55 §6.1, email links)**: Sign In / Providers → Email **on**, **Confirm email on**
  (required: without it Auth links any typed address at once, unverified), "Secure email change"
  on. **SMTP**: Authentication → Emails → SMTP settings with the mail provider (e.g. Resend),
  sender `hello@makecalgarytalk.com`; Supabase's built-in mailer only sends a few test emails per
  hour. Then set `VITE_EMAIL_LINKING=true` in Cloudflare Pages (step 4).

## 4. Cloudflare Pages (operator)
1. Workers & Pages → Create → Pages → connect GitHub repo `makecalgarytalk`.
2. Build: root directory `frontend`, command `npm run build`, output `dist`, production branch `main`.
3. Environment variables (Production and Preview):
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_TURNSTILE_SITE_KEY`,
   `VITE_GOOGLE_LINKING=true` (after step 6), `VITE_EMAIL_LINKING=true` (after SMTP, step 3), `NODE_VERSION=20`.
   For link previews (PLAN.md M13), also the Functions variables `SUPABASE_URL` and
   `SUPABASE_ANON_KEY` (the same values without the `VITE_` prefix). Pages picks up
   `frontend/functions/_middleware.ts` by itself (root directory `frontend`).
4. Custom domains: add `makecalgarytalk.com` (and `www` → redirect).
   Check link previews after deploy: paste a `?post=<id>` and an `?invite=<code>` link into the
   Facebook Sharing Debugger and an iMessage/WhatsApp chat; each shows its own title and the card
   image (`/og.png`). A link without one of those shows the site's default preview.
   PWA: Chrome DevTools → Application → Manifest shows MakeCalgaryTalk with 3 icons; `sw.js` must
   not be cached by the CDN for long (Pages serves it with revalidation by default).
5. Web Analytics: enable for the site (no cookies, no code change).
6. Security and cache headers: `frontend/public/_headers` does not exist yet in v2 (it was v1's); add it before launch (M15).

## 5. Turnstile (operator, Cloudflare dashboard → Turnstile)
Add a widget for `makecalgarytalk.com` (+ `localhost` if wanted). Site key → Pages env
`VITE_TURNSTILE_SITE_KEY`; secret → Supabase CAPTCHA setting (step 3).

## 6. Google sign-in (operator, Google Cloud console)
1. APIs & Services → OAuth consent screen: External, app name MakeCalgaryTalk, support email
   hello@makecalgarytalk.com, links to `/privacy.html` and `/terms.html`.
2. Credentials → OAuth client ID (Web): authorised redirect URI
   `https://<ref>.supabase.co/auth/v1/callback`; for local testing also
   `http://127.0.0.1:55421/auth/v1/callback`.
3. Supabase → Authentication → Providers → Google: paste client ID and secret.
4. Check together: link Google on a phone, play, sign in with Google on another device → same
   villager and progress (M6 Handoff).

## 7. Email (operator, Cloudflare → Email → Email Routing)
Create `hello@makecalgarytalk.com` forwarding to the operator's inbox. Send a test mail.

## 8. Operator access to the dashboard
After signing in on the live site, find your user id (Supabase → Authentication → Users) and
run in the SQL editor:
```sql
insert into ops.operators (user_id) values ('<your-user-id>');
```
Then Home shows **Operator tools** (reports, Calgary Today, notices, questions, market switch,
buildings, metrics). Every operator action is written to `ops.log`.

## 9. Account deletion requests
Supabase → Authentication → Users → delete the user. Every game table references `auth.users`
with `on delete cascade`, so the player's rows go with it (community totals stay).

## 10. Before the public launch
- [ ] Family/friends playtest done, feedback triaged (PLAN.md M16)
- [ ] Supabase upgraded to **Pro** (no pausing, daily backups)
- [ ] Low-end phone check on a real device
- [ ] Error monitoring with Sentry (free plan; requirement.md §20.1 — deferred by the operator on 2026-11-23 until after the family/friends playtest)
