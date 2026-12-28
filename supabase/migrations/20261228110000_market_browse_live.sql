-- Module: market — requirement v2.33 (M14E): the Browse list updates live.
--  * One shared private Broadcast topic, market:listings, for everyone looking at the list (visitors too).
--  * The signal says only "the list changed": no listing id, community or person. The app re-reads
--    market_listings(), so visibility, blocks and hidden listings stay decided there.
--  * Receive only: there is no insert policy, so clients cannot broadcast on it.

create or replace function market.browse_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Postgres without the Realtime service (CI database job) has no realtime.send: stay silent.
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return null;
  end if;
  begin
    execute 'select realtime.send($1, $2, $3, true)' using '{}'::jsonb, 'listings_changed', 'market:listings';
  exception when others then
    -- A live signal must never fail the action itself.
    raise warning 'market browse signal failed: %', sqlerrm;
  end;
  return null;
end
$$;
revoke all on function market.browse_signal() from public;

create trigger market_browse_live_added
  after insert or delete on market.listings
  for each row execute function market.browse_signal();

-- Only changes a neighbour can see on Browse.
create trigger market_browse_live_changed
  after update on market.listings
  for each row
  when ((old.status, old.reserved_trade_id, old.hidden_at, old.removed_at)
        is distinct from (new.status, new.reserved_trade_id, new.hidden_at, new.removed_at))
  execute function market.browse_signal();

do $$
begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists market_browse_receive on realtime.messages;
    create policy market_browse_receive on realtime.messages
      for select to anon, authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and (select realtime.topic()) = 'market:listings'
      );
  end if;
end
$$;
