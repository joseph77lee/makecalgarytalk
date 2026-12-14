-- Shared pieces for M6 Community Stages (requirement.md v2.1 §10), kept in their owning modules.

-- talk: residents who Talked (post, comment, answer, guestbook) on or after a Calgary day.
create or replace function talk.active_users(p_since date)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select author_id from talk.posts where calgary_day >= p_since and removed_at is null
  union
  select author_id from talk.comments where calgary_day >= p_since and removed_at is null
  union
  select a.user_id from talk.activity a where a.calgary_day >= p_since
$$;
revoke all on function talk.active_users(date) from public;
grant execute on function talk.active_users(date) to service_role;

-- accounts: residents and their communities (signed up with a name and a community).
create or replace function accounts.community_members()
returns table (user_id uuid, community_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.community_code from accounts.profiles p
  where p.community_code is not null and p.display_name is not null
$$;

-- accounts: location verification is not open yet (M11 replaces this with the real switch).
create or replace function accounts.verification_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select false $$;

revoke all on function accounts.community_members() from public;
revoke all on function accounts.verification_open() from public;
grant execute on function accounts.community_members() to service_role;
grant execute on function accounts.verification_open() to service_role;
