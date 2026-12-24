-- Module: market — no pickup time (requirement.md v2.23 §13.3). Times and places are agreed in the chat.
--   * The reminder time is gone: market_propose_appointment / market_cancel_appointment / market_didnt_happen
--     are dropped, and pending reminder emails are skipped.
--   * "Did you sell it to <name>?" is asked a day after reserving; "Not yet" (keep reserved) asks again two
--     days later. It replaces the after-meeting question and "Still reserved?".
--   * No-show reports: while the listing is reserved for the chat, or up to 30 days after that reservation ended.
--   * A reservation that ends (cancelled by either side, or its chat ended / listing closed / removed) sends the
--     other side one email; not for blocks, quiet chats or a deleted account.

drop function if exists public.market_propose_appointment(uuid, text, text, timestamp);
drop function if exists public.market_cancel_appointment(uuid);
drop function if exists public.market_didnt_happen(uuid);

update notify.outbox set status = 'skipped', reason = 'pickup times removed'
 where kind = 'trade_reminder' and status = 'pending';


create or replace function market.trade_json(t market.trades, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (
    select l,
           market.giver(t) as giver,
           case when t.owner_id = p_viewer then t.other_id else t.owner_id end as them,
           (select r from market.reviews r where r.trade_id = t.id and r.author_id = p_viewer) as mine,
           (select r from market.reviews r where r.trade_id = t.id and r.author_id is distinct from p_viewer) as theirs
    from market.listings l where l.id = t.listing_id
  ),
  g as (
    select f.*,
      f.giver = p_viewer as i_give,
      coalesce((f.l).reserved_trade_id = t.id, false) as reserved_me,
      ((f.l).reserved_trade_id is not null and (f.l).reserved_trade_id <> t.id) as reserved_other,
      coalesce((f.l).done_trade_id = t.id, false) as done_me,
      ((f.l).done_at is not null and (f.l).done_trade_id is distinct from t.id) as done_other,
      (t.appt_ok_at is not null and t.meet_at is not null) as appt_ok,
      (t.meet_at is not null and t.meet_at <= now()) as meet_passed,
      ((f.mine).author_id is not null) as i_reviewed,
      ((f.theirs).author_id is not null) as they_reviewed
    from f
  ),
  h as (
    select g.*,
      ((g.l).kind = 'looking' or (g.l).handover in ('home', 'either')) as home_ok,
      -- The address shows to both while reserved for this chat (48 hours from sending), and for 24 hours after Done.
      (t.pickup_note is not null
        and t.pickup_note_at > coalesce(case when g.done_me then (g.l).done_at end, now()) - interval '48 hours'
        and (g.reserved_me and t.status = 'proposed' or g.done_me and (g.l).done_at > now() - interval '24 hours')) as note_visible,
      (g.done_me and (g.i_reviewed and g.they_reviewed or (g.l).done_at < now() - interval '7 days')) as revealed,
      (t.status = 'proposed' and (g.l).status = 'open' and (g.l).done_at is null and (g.l).removed_at is null) as open_chat
    from g
  ),
  k as (
    select h.*,
      null::boolean as unused
    from h
  )
  select jsonb_build_object(
    'id', t.id,
    'listing_id', t.listing_id,
    'listing_title', (k.l).title,
    'listing_kind', (k.l).kind,
    'listing_price_cents', (k.l).price_cents,
    'listing_handover', (k.l).handover,
    'listing_pay_cash', (k.l).kind = 'sell' and (k.l).pay_cash,
    'listing_pay_etransfer', (k.l).kind = 'sell' and (k.l).pay_etransfer,
    'listing_under_review', (k.l).hidden_at is not null,
    'listing_state', case
      when (k.l).removed_at is not null then 'removed'
      when k.done_me then 'done_me'
      when k.done_other then 'done_other'
      when (k.l).status = 'closed' then 'closed'
      when k.reserved_me then 'reserved_me'
      when k.reserved_other then 'reserved_other'
      else 'open' end,
    -- Only the giver learns who the listing is reserved for; others just see "Reserved".
    'reserved_with_name', case when k.reserved_other and k.i_give then
      (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = (k.l).reserved_trade_id) end,
    'done_outside', (k.l).done_outside,
    'role', case when t.owner_id = p_viewer then 'owner' else 'other' end,
    'i_give', k.i_give,
    'with_name', accounts.display_name_of(k.them),
    'with_left', k.them is null,
    'with_trust', market.trust_json(k.them),
    'with_reply_bucket', market.reply_bucket(k.them),
    'status', case t.status when 'proposed' then 'live' when 'completed' then 'done' else 'ended' end,
    'end_reason', t.end_reason,
    'ended_by_me', t.ended_by is not distinct from p_viewer and t.ended_by is not null,
    'ended_by_them', t.ended_by is not distinct from k.them and t.ended_by is not null,
    'ended_local', case when t.ended_at is not null then to_char(t.ended_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end
  ) || jsonb_build_object(
    -- (split in two: jsonb_build_object takes at most 100 arguments)
    'appointment', case when t.appt_proposed_at is null or t.meet_at is null then null else jsonb_build_object(
      'by_me', t.appt_by is not distinct from p_viewer,
      'ok', k.appt_ok,
      'pickup_kind', t.pickup_kind,
      'place', t.place,
      'meet_local', to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM'),
      'meet_day', common.calgary_day(t.meet_at),
      'passed', k.meet_passed,
      'expired', not k.appt_ok and k.meet_passed) end,
    'appt_cancelled_by_them', t.appt_cancelled_at is not null and t.appt_cancelled_by is not distinct from k.them and t.appt_proposed_at is null,
    'released_by_them', t.released_at is not null and t.released_by is not distinct from k.them and not k.reserved_me,
    'home_allowed', k.home_ok,
    'meet_allowed', (k.l).kind = 'looking' or (k.l).handover in ('meet', 'either'),
    'pickup_note', case when k.note_visible then t.pickup_note end,
    'address_sent', k.i_give and k.note_visible,
    'address_until_local', case when k.note_visible and t.status = 'proposed' then
      to_char((t.pickup_note_at + interval '48 hours') at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end,
    'can_share_address', k.open_chat and k.i_give and k.reserved_me and k.home_ok and k.them is not null,
    'picked_up', t.picked_up_at is not null,
    'prompt', case
      when not k.open_chat or not k.i_give then null
      when k.reserved_me and t.picked_up_at is not null then 'picked_up'
      -- "Did you sell it to <name>?" a day after reserving; "Not yet" asks again two days later.
      when k.reserved_me and (k.l).reserved_at < now() - interval '1 day'
           and ((k.l).reserve_checked_at is null or (k.l).reserve_checked_at < now() - interval '2 days') then 'sold_check'
    end,
    'can_propose', k.open_chat and k.reserved_me and (k.l).hidden_at is null and k.them is not null,
    'can_reserve', k.open_chat and k.i_give and (k.l).reserved_trade_id is null and (k.l).hidden_at is null and k.them is not null,
    'can_release', k.open_chat and k.reserved_me,
    'can_complete', k.open_chat and k.i_give and k.them is not null,
    'can_not_me', k.done_me and not k.i_give and t.not_me_at is null and (k.l).done_at > now() - interval '7 days',
    'my_review', case when not k.i_reviewed then null when (k.mine).good then 'good' else 'problem' end,
    'my_note', case when k.i_reviewed then nullif((k.mine).note, '') end,
    'they_reviewed', k.they_reviewed,
    'reviews_revealed', k.revealed,
    'their_review', case when k.revealed and k.they_reviewed then case when (k.theirs).good then 'good' else 'problem' end end,
    -- A 😕 note goes to the operator only, never to the person it is about.
    'their_note', case when k.revealed and k.they_reviewed and (k.theirs).good then nullif((k.theirs).note, '') end,
    'can_review', k.done_me and t.not_me_at is null and not k.i_reviewed and k.them is not null
      and (k.l).done_at > now() - interval '30 days',
    'review_until_local', case when k.done_me then to_char(((k.l).done_at + interval '30 days') at time zone 'America/Edmonton', 'Dy Mon FMDD') end,
    'i_reported_no_show', exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'can_report_no_show', k.them is not null and (k.reserved_me or t.released_at > now() - interval '30 days')
      and not exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'watching', exists (select 1 from market.watchers w where w.listing_id = t.listing_id and w.user_id = p_viewer),
    -- A changed appointment starts from its own time while it is ahead; otherwise the server's suggestion.
    'suggest_day', to_char(case when t.meet_at > now() then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'YYYY-MM-DD'),
    'suggest_time', to_char(case when t.meet_at > now() then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'HH24:MI'),
    'message_count', (select count(*) from market.messages m where m.trade_id = t.id),
    'last_message', (select m.body from market.messages m where m.trade_id = t.id order by m.created_at desc, m.id desc limit 1),
    'unread', market.trade_unread(t, p_viewer)
  )
  from k
$$;

create or replace function market.end_chat(p_trade uuid, p_reason text, p_by uuid)
returns market.trades
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t market.trades;
  v_reserved boolean;
begin
  select * into t from market.trades where id = p_trade and status = 'proposed';
  if not found then return t; end if;
  v_reserved := exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id);
  if v_reserved then
    perform market.release_listing(t.listing_id);
  end if;
  -- One update, so the email trigger sees the end and the released reservation together.
  update market.trades
     set status = 'cancelled', end_reason = p_reason, ended_by = p_by, ended_at = clock_timestamp(), pickup_note = null,
         released_by = case when v_reserved then p_by else released_by end,
         released_at = case when v_reserved then clock_timestamp() else released_at end
   where id = p_trade
   returning * into t;
  return t;
end
$$;

create or replace function public.market_report_no_show(trade_id uuid, note text default '')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.party(trade_id, uid);
  them uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
  n text := btrim(coalesce(note, ''));
begin
  if char_length(n) > 200 then raise exception 'a note is at most 200 characters' using errcode = '22023'; end if;
  -- While reserved for this chat, or up to 30 days after the reservation ended (v2.23: no appointment times).
  if them is null or not (exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id)
                          or t.released_at > now() - interval '30 days') then
    raise exception 'you can report a no-show for a reserved trade' using errcode = '22023';
  end if;
  insert into market.no_shows (trade_id, reporter_id, subject_id, calgary_day, note)
  values (t.id, uid, them, common.calgary_day(now()), n)
  on conflict do nothing;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- Emails for trades (v2.23): only when a reservation ends, to the side that did not end it.
create or replace function notify.on_trade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  title text;
  u uuid;
  actor uuid := coalesce(new.released_by, new.ended_by);
  giver uuid := market.giver(new);
  who text;
  body text;
begin
  if new.released_at is null or new.released_at is not distinct from old.released_at then return new; end if;
  if coalesce(new.end_reason, '') in ('blocked', 'quiet', 'left', 'not_me') then return new; end if;
  select l.title into title from market.listings l where l.id = new.listing_id;
  foreach u in array array[new.owner_id, new.other_id] loop
    continue when u is null or u is not distinct from actor;
    who := case
      when new.end_reason = 'removed' then 'The MakeCalgaryTalk team removed the listing'
      when new.end_reason = 'listing_closed' then coalesce(accounts.display_name_of(actor), 'Your neighbour') || ' closed the listing'
      when new.status = 'cancelled' then coalesce(accounts.display_name_of(actor), 'Your neighbour') || ' ended the chat'
      else coalesce(accounts.display_name_of(actor), 'Your neighbour') || ' cancelled the reservation'
    end;
    body := who || '. ' || case when u = giver
        then 'Your listing is open again for other neighbours.'
        else 'It is no longer reserved for you, so you do not need to go. Any pickup address was removed.' end
      || chr(10) || chr(10) || 'See the trade chat for details.';
    -- clock_timestamp(): two endings of one chat are two emails (send_after is part of the key).
    perform notify.enqueue(u, 'trade_cancelled', new.id, clock_timestamp(),
      'Reservation ended — ' || coalesce(title, 'your trade'), body, '/');
  end loop;
  return new;
end
$$;
revoke all on function notify.on_trade() from public;

drop trigger if exists notify_trade on market.trades;
create trigger notify_trade after update of status, released_at on market.trades
for each row execute function notify.on_trade();

