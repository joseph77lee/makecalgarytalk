-- Module: market — requirement v2.27 §13.3.
-- The receiver's "✓ I received the item" is no longer offered right after reserving. A day after reserving,
-- until they confirm, the receiver's deal strip asks "Did you get the item?" (prompt 'received_check').
-- It is quiet: it does not mark My listings (needs_me stays for the giver's questions only) and sends nothing.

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
      when not k.open_chat or not k.reserved_me then null
      when k.i_give and t.picked_up_at is not null then 'picked_up'
      -- "Did you sell it to <name>?" a day after reserving; "Not yet" asks again two days later.
      when k.i_give and (k.l).reserved_at < now() - interval '1 day'
           and ((k.l).reserve_checked_at is null or (k.l).reserve_checked_at < now() - interval '2 days') then 'sold_check'
      -- v2.27: the receiver's quiet "Did you get the item?" in the strip, a day after reserving, until they confirm.
      when not k.i_give and t.picked_up_at is null and (k.l).reserved_at < now() - interval '1 day' then 'received_check'
    end,
    'can_propose', k.open_chat and k.reserved_me and (k.l).hidden_at is null and k.them is not null,
    'can_reserve', k.open_chat and k.i_give and (k.l).reserved_trade_id is null and (k.l).hidden_at is null and k.them is not null,
    'can_release', k.open_chat and k.reserved_me,
    'can_complete', k.open_chat and k.i_give and k.them is not null,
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

create or replace function public.market_my_listings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(market.listing_json(l, uid) || jsonb_build_object(
             'live_chats', (select count(*) from market.trades x where x.listing_id = l.id and x.status = 'proposed'),
             'reserved_with', (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = l.reserved_trade_id),
             'done_with', (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = l.done_trade_id),
             -- A question from the app waits for me on one of its chats (reserve, after the meeting, …).
             'needs_me', exists (select 1 from market.trades x where x.listing_id = l.id and x.status = 'proposed'
                                 and (market.trade_json(x, uid) ->> 'prompt') in ('sold_check', 'picked_up')))
           order by (l.status = 'open') desc, l.created_at desc)
    from market.listings l
    where l.seller_id = uid and l.removed_at is null
      and (l.status = 'open' or l.created_at > now() - interval '30 days' or l.done_at > now() - interval '30 days')
  ), '[]'::jsonb);
end
$$;
