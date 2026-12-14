-- Module: accounts — residents who visited today (requirement.md v2.3 §14 ticker). One row per
-- resident per Calgary day (day level only, never a time). Recorded once per page load.

create table accounts.seen (
  user_id uuid not null references auth.users (id) on delete cascade,
  calgary_day date not null,
  primary key (user_id, calgary_day)
);
alter table accounts.seen enable row level security;

-- Records today's visit for a signed-in resident (anon: records nothing) and returns how many
-- residents visited today.
create or replace function public.accounts_seen_today()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := common.calgary_day(now());
begin
  if uid is not null and exists (select 1 from accounts.profiles p where p.user_id = uid) then
    insert into accounts.seen (user_id, calgary_day) values (uid, today) on conflict do nothing;
  end if;
  return jsonb_build_object('visitors_today', (select count(*) from accounts.seen s where s.calgary_day = today));
end
$$;

revoke all on function public.accounts_seen_today() from public;
grant execute on function public.accounts_seen_today() to anon, authenticated;
