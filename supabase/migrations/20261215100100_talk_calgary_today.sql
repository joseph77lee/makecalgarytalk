-- Module: talk — "Calgary Today" by the Town Crier account and the moderation internals the
-- operator's admin screen uses (requirement.md v2.6 §20.1, §12.1).
--
-- The Town Crier is a system account with no sign-in (no email, no community, so it is not a
-- resident and has no house). Its posts are Calgary-wide, carry a public source link, and never
-- link to Facebook groups (§20.1: never copy Facebook group posts).

-- The Town Crier account (fixed id).
create or replace function talk.crier_id()
returns uuid
language sql
immutable
set search_path = ''
as $$ select 'c0000000-0000-4000-8000-00000000c1e4'::uuid $$;

insert into auth.users (id, aud, role, created_at, updated_at, is_sso_user, is_anonymous)
values (talk.crier_id(), 'authenticated', 'authenticated', now(), now(), false, false)
on conflict (id) do nothing;
insert into accounts.profiles (user_id, display_name) values (talk.crier_id(), 'Town Crier')
on conflict (user_id) do update set display_name = 'Town Crier';

alter table talk.posts
  add column if not exists source_url text check (source_url is null or source_url ~ '^https://');

-- Public post JSON gains the crier flag and the source link.
create or replace function talk.post_json(p talk.posts, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'category', p.category,
    'body', p.body,
    'author_name', accounts.display_name_of(p.author_id),
    'author_key', common.public_key(p.author_id),
    'mine', coalesce(p.author_id = p_viewer, false),
    'community_code', p.community_code,
    'community_name', communities.name_of(p.community_code),
    'day', p.calgary_day,
    'days_ago', common.calgary_day(now()) - p.calgary_day,
    'helpful_count', (select count(*) from talk.reactions r where r.post_id = p.id),
    'comment_count', (select count(*) from talk.comments c where c.post_id = p.id and c.removed_at is null),
    'i_helpful', exists (select 1 from talk.reactions r where r.post_id = p.id and r.user_id = p_viewer),
    'popular', p.popular_at is not null,
    'hidden', p.hidden_at is not null,
    'question', p.prompt,
    'place_name', p.place_name,
    'crier', p.author_id = talk.crier_id(),
    'source_url', p.source_url
  )
$$;

-- Internal (operator): a "Calgary Today" post in the main stream.
create or replace function talk.post_today(p_body text, p_source_url text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b text := btrim(coalesce(p_body, ''));
  u text := btrim(coalesce(p_source_url, ''));
  pid uuid;
begin
  if char_length(b) not between 20 and 2000 then raise exception 'Calgary Today is 20 to 2000 characters' using errcode = '22023'; end if;
  if u !~ '^https://[^\s/]+\.[^\s]+$' then raise exception 'add the public source (an https link)' using errcode = '22023'; end if;
  if u ~* '^https://([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me)(/|$)' then
    raise exception 'never copy Facebook group posts; link the public source instead' using errcode = '22023';
  end if;
  insert into talk.posts (author_id, action_id, category, community_code, body, calgary_day, source_url)
  values (talk.crier_id(), gen_random_uuid(), 'general', 'CALGARY', b, common.calgary_day(now()), u)
  returning id into pid;
  return pid;
end
$$;

-- Internal (operator): put a hidden post back and set its reports aside.
create or replace function talk.restore_post(p_post uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update talk.posts set hidden_at = null where id = p_post and removed_at is null;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  -- Restored: earlier reports no longer count toward hiding it again.
  update talk.reports set qualified = false where post_id = p_post;
end
$$;

create or replace function talk.author_of(p_post uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select author_id from talk.posts where id = p_post $$;

-- Internal (operator): hidden posts and reported ones, most reported first.
create or replace function talk.moderation_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(q order by (q ->> 'hidden')::boolean desc, (q ->> 'reports')::int desc, q ->> 'day' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'post',
      'id', p.id,
      'body', p.body,
      'author_name', accounts.display_name_of(p.author_id),
      'author_key', common.public_key(p.author_id),
      'community_name', communities.name_of(p.community_code),
      'day', p.calgary_day,
      'hidden', p.hidden_at is not null,
      'reports', (select count(*) from talk.reports r where r.post_id = p.id and r.qualified),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.reports r where r.post_id = p.id)
    ) as q
    from talk.posts p
    where p.removed_at is null
      and (p.hidden_at is not null or exists (select 1 from talk.reports r where r.post_id = p.id and r.qualified))
    limit 200
  ) x
$$;

-- Internal (operator): notices on the notice board can be taken down.
create or replace function talk.remove_notice(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update talk.notices set removed_at = coalesce(removed_at, now()) where id = p_id;
  if not found then raise exception 'notice not found' using errcode = 'P0002'; end if;
end
$$;

revoke all on function talk.crier_id() from public;
revoke all on function talk.post_today(text, text) from public;
revoke all on function talk.restore_post(uuid) from public;
revoke all on function talk.author_of(uuid) from public;
revoke all on function talk.moderation_queue() from public;
revoke all on function talk.remove_notice(uuid) from public;
