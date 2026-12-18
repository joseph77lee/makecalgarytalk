-- Module: social — view blocked neighbours and unblock them in Account settings (requirement.md v2.9 §14).
-- Blocking stays silent (no notification to the blocked user) and exposes only public_key + display_name.

create or replace function public.social_blocked_list()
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
    select jsonb_agg(jsonb_build_object(
      'key', common.public_key(b.blocked_id),
      'name', coalesce(accounts.display_name_of(b.blocked_id), 'A neighbour')
    ) order by coalesce(accounts.display_name_of(b.blocked_id), 'A neighbour'))
    from social.blocks b
    where b.owner_id = uid
  ), '[]'::jsonb);
end
$$;

create or replace function public.social_unblock(public_key text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  removed integer;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if public_key is null or btrim(public_key) = '' then return false; end if;
  delete from social.blocks b
  where b.owner_id = uid and common.public_key(b.blocked_id) = public_key;
  get diagnostics removed = row_count;
  return removed > 0;
end
$$;

revoke all on function public.social_blocked_list() from public;
revoke all on function public.social_unblock(text) from public;
grant execute on function public.social_blocked_list() to authenticated;
grant execute on function public.social_unblock(text) to authenticated;
