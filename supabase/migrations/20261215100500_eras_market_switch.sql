-- Module: eras — the operator's marketplace switch (requirement.md v2.6 §13.1, §20.1):
-- 'auto' follows the default (opens with the Railway Era), 'on' and 'off' override it.

create or replace function eras.set_market(p_mode text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_mode not in ('auto', 'on', 'off') then raise exception 'mode is auto, on or off' using errcode = '22023'; end if;
  update eras.settings set market_override = case p_mode when 'on' then true when 'off' then false end;
end
$$;

create or replace function eras.market_mode()
returns text
language sql
stable
security definer
set search_path = ''
as $$ select case (select market_override from eras.settings) when true then 'on' when false then 'off' else 'auto' end $$;

revoke all on function eras.set_market(text) from public;
revoke all on function eras.market_mode() from public;
