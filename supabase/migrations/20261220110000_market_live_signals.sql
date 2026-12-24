-- Module: market — live trade chat signals (requirement v2.12 §13.3, §19.4.4).
-- Each resident has one private Supabase Realtime Broadcast channel, `market:user:<id>`. When a trade
-- gets a message or changes (deal, meeting, address, completion, cancel, pending on its listing),
-- both parties receive a signal carrying only the trade id; the client re-reads through the usual
-- RPCs, so message text, porch addresses and warnings never travel over Realtime. Realtime RLS lets
-- a resident listen only to their own channel, and nobody can broadcast to it from a client.
-- Read receipts (owner_read_at / other_read_at) do not signal: reading would otherwise ping-pong.

create or replace function market.live_signal(p_user uuid, p_trade uuid, p_event text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Postgres without the Realtime service (CI database job) has no realtime.send: stay silent.
  if p_user is null or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return;
  end if;
  begin
    execute 'select realtime.send($1, $2, $3, true)'
      using jsonb_build_object('trade_id', p_trade), p_event, 'market:user:' || p_user::text;
  exception when others then
    -- A live signal must never fail the trade action itself.
    raise warning 'market live signal failed: %', sqlerrm;
  end;
end
$$;
revoke all on function market.live_signal(uuid, uuid, text) from public;

create or replace function market.on_message_live()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t market.trades;
begin
  select * into t from market.trades where id = new.trade_id;
  if found then
    perform market.live_signal(t.owner_id, t.id, 'trade_message');
    perform market.live_signal(t.other_id, t.id, 'trade_message');
  end if;
  return null;
end
$$;
revoke all on function market.on_message_live() from public;

create or replace function market.on_trade_live()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  x market.trades;
begin
  if tg_op = 'INSERT' then
    perform market.live_signal(new.owner_id, new.id, 'trade_update');
    return null;
  end if;
  -- Only real changes signal; read receipts alone do not.
  if (to_jsonb(new) - 'owner_read_at' - 'other_read_at') = (to_jsonb(old) - 'owner_read_at' - 'other_read_at') then
    return null;
  end if;
  perform market.live_signal(new.owner_id, new.id, 'trade_update');
  perform market.live_signal(new.other_id, new.id, 'trade_update');
  -- A status change can make the listing pending or open again for the other buyers.
  if old.status is distinct from new.status then
    for x in
      select * from market.trades
      where listing_id = new.listing_id and id <> new.id and status in ('proposed', 'confirmed')
    loop
      perform market.live_signal(x.other_id, x.id, 'trade_update');
    end loop;
  end if;
  return null;
end
$$;
revoke all on function market.on_trade_live() from public;

drop trigger if exists market_message_live on market.messages;
create trigger market_message_live after insert on market.messages
for each row execute function market.on_message_live();

drop trigger if exists market_trade_live on market.trades;
create trigger market_trade_live after insert or update on market.trades
for each row execute function market.on_trade_live();

-- Realtime authorization: a resident may receive Broadcast only on their own market channel.
-- (No insert policy: clients cannot broadcast to these channels.)
do $$
begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists market_own_channel_receive on realtime.messages;
    create policy market_own_channel_receive on realtime.messages
      for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and (select realtime.topic()) = 'market:user:' || (select auth.uid())::text
      );
  end if;
end
$$;
