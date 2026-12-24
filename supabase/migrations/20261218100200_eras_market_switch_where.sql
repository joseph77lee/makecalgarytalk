-- Module: eras — add WHERE clause to eras.set_market so PostgREST / pg_safeupdate allows the
-- operator to toggle the marketplace switch from the admin screen.

create or replace function eras.set_market(p_mode text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_mode not in ('auto', 'on', 'off') then raise exception 'mode is auto, on or off' using errcode = '22023'; end if;
  update eras.settings set market_override = case p_mode when 'on' then true when 'off' then false end where id = true;
end
$$;
