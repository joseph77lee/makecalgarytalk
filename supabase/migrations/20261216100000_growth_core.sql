-- Module: growth — invite links and the era share card (requirement.md v2.7 §6.2 step 1, §11, §14,
-- §10). Every resident has one invite code; a link with it preselects the inviter's community for
-- the new resident. When the invited friend writes their first Talk, the inviter earns 20 Materials
-- (at most 10 a Calgary month). The friend never sees who else was invited; the inviter sees only
-- counts.

create schema if not exists growth;
revoke all on schema growth from public;

-- A resident's invite code: short, stable, unguessable (from the salted public key).
create or replace function growth.code_of(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select upper(left(common.public_key(p_user), 8)) $$;

create or replace function growth.user_of(p_code text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id from accounts.profiles p
  where p.community_code is not null and p.display_name is not null
    and growth.code_of(p.user_id) = upper(btrim(p_code))
  limit 1
$$;

-- Who invited whom (one inviter per resident) and when the reward was given.
create table growth.referrals (
  invitee_id uuid primary key references auth.users (id) on delete cascade,
  inviter_id uuid not null references auth.users (id) on delete cascade,
  calgary_day date not null,
  rewarded_day date
);
alter table growth.referrals enable row level security;
create index referrals_inviter on growth.referrals (inviter_id);

-- materials: the invite reward (§11: 20; the monthly cap of 10 is kept in growth.reward below; the
-- daily cap here only stops a burst). Redefined with every earlier rule.
create or replace function materials.rule(p_reason text, out amount integer, out daily_cap integer)
language sql
immutable
set search_path = ''
as $$
  select r.amount, r.cap
  from (values
    ('post', 3, 3),
    ('event_post', 5, 1),
    ('helpful_received', 1, 30),
    ('helpful_given', 1, 5),
    ('comment', 1, 10),
    ('daily_answer', 5, 1),
    ('market_post', 3, 2),
    ('trade', 10, 3),
    ('guestbook', 1, 5),
    ('invite', 20, 10)
  ) as r(reason, amount, cap)
  where r.reason = p_reason
$$;

-- Internal: the invited friend wrote Talk; reward the inviter once (10 a Calgary month at most).
create or replace function growth.reward(p_invitee uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r growth.referrals;
  today date := common.calgary_day(now());
begin
  select * into r from growth.referrals where invitee_id = p_invitee and rewarded_day is null for update;
  if not found then return; end if;
  update growth.referrals set rewarded_day = today where invitee_id = p_invitee;
  if (select count(*) from growth.referrals x
      where x.inviter_id = r.inviter_id and x.rewarded_day is not null
        and date_trunc('month', x.rewarded_day) = date_trunc('month', today)) <= 10 then
    perform materials.grant(r.inviter_id, 'invite', md5('invite:' || p_invitee::text)::uuid);
  end if;
end
$$;

-- Any Talk by the invitee (posts and answers, comments, and the other kinds noted in talk.activity:
-- guestbook, market) counts as their first Talk.
create or replace function growth.on_talk()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  who uuid := coalesce(to_jsonb(new) ->> 'author_id', to_jsonb(new) ->> 'user_id')::uuid;
begin
  if who is not null and exists (select 1 from growth.referrals where invitee_id = who and rewarded_day is null) then
    perform growth.reward(who);
  end if;
  return new;
end
$$;

create trigger growth_post after insert on talk.posts for each row execute function growth.on_talk();
create trigger growth_comment after insert on talk.comments for each row execute function growth.on_talk();
create trigger growth_activity after insert on talk.activity for each row execute function growth.on_talk();

-- ---------------------------------------------------------------------------------------------
-- RPCs

-- What an invite link shows before sign-in: who invited (first name), their community, and how far
-- it is from independence. Unknown codes return null (nothing to show).
create or replace function public.growth_invite_preview(code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when u is null then null else jsonb_build_object(
    'inviter_name', accounts.display_name_of(u),
    'community_code', accounts.community_of(u),
    'community_name', communities.name_of(accounts.community_of(u)),
    'to_independence', (select case when communities.rank_of(s.stage) >= 2 then null else greatest(0, 25 - s.active) end
                        from communities.stages s where s.code = accounts.community_of(u)))
  end
  from (select growth.user_of(code) as u) x
$$;

-- A new resident records who invited them (once; only within 7 days of joining, before any Talk,
-- never themselves). Returns the preview.
create or replace function public.growth_claim(code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  inviter uuid := growth.user_of(code);
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if inviter is null then raise exception 'unknown invite' using errcode = 'P0002'; end if;
  if inviter = uid then return jsonb_build_object('claimed', false, 'reason', 'own link'); end if;
  if accounts.created_at_of(uid) < now() - interval '7 days' then return jsonb_build_object('claimed', false, 'reason', 'not new'); end if;
  if talk.last_talk_day(uid) is not null then return jsonb_build_object('claimed', false, 'reason', 'already talking'); end if;
  insert into growth.referrals (invitee_id, inviter_id, calgary_day) values (uid, inviter, common.calgary_day(now()))
  on conflict (invitee_id) do nothing;
  return jsonb_build_object('claimed', found, 'preview', public.growth_invite_preview(code));
end
$$;

-- My invite link and my contribution this era (§11: "This era: 12 Talks, 2 residents invited").
create or replace function public.growth_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  since date := (select r.calgary_day from eras.reached r where r.era = eras.current());
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  return jsonb_build_object(
    'code', growth.code_of(uid),
    'invited', (select count(*) from growth.referrals r where r.inviter_id = uid),
    'joined_and_talked', (select count(*) from growth.referrals r where r.inviter_id = uid and r.rewarded_day is not null),
    'era_talks', (select count(*) from talk.posts p where p.author_id = uid and p.removed_at is null and p.calgary_day >= coalesce(since, '2026-01-01'))
               + (select count(*) from talk.comments c where c.author_id = uid and c.removed_at is null and c.calgary_day >= coalesce(since, '2026-01-01')),
    'era_invited', (select count(*) from growth.referrals r where r.inviter_id = uid and r.calgary_day >= coalesce(since, '2026-01-01')),
    'community_code', accounts.community_of(uid),
    'community_name', communities.name_of(accounts.community_of(uid))
  );
end
$$;

-- Link previews (OG tags) for shared links: day-level, public facts only.
create or replace function public.growth_og(kind text, id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p talk.posts;
  h houses.houses;
  u uuid;
begin
  if kind = 'post' then
    select * into p from talk.posts where talk.posts.id = (case when growth_og.id ~ '^[0-9a-f-]{36}$' then growth_og.id::uuid end);
    if not found or p.removed_at is not null or p.hidden_at is not null then return null; end if;
    return jsonb_build_object(
      'title', case when p.author_id = talk.crier_id() then 'Calgary Today' else coalesce(accounts.display_name_of(p.author_id), 'A neighbour')
                 || coalesce(' in ' || communities.name_of(p.community_code), '') end || ' · MakeCalgaryTalk',
      'description', left(p.body, 180));
  elsif kind = 'house' then
    select * into h from houses.houses where houses.houses.id = (case when growth_og.id ~ '^[0-9a-f-]{36}$' then growth_og.id::uuid end);
    if not found or houses.fade_of(h.user_id) >= 1 then return null; end if;
    return jsonb_build_object(
      'title', coalesce(h.house_name, coalesce(accounts.display_name_of(h.user_id), 'A neighbour') || '''s house') || ' · MakeCalgaryTalk',
      'description', 'A Level ' || houses.level_of(h.user_id) || ' house in ' || coalesce(communities.name_of(accounts.community_of(h.user_id)), 'Calgary')
                     || '. Every post and reaction grows the town.');
  elsif kind = 'community' then
    if not communities.exists(upper(growth_og.id)) then return null; end if;
    return jsonb_build_object(
      'title', communities.name_of(upper(growth_og.id)) || ' on MakeCalgaryTalk',
      'description', 'Neighbourhood news, the daily question and safe trades in ' || communities.name_of(upper(growth_og.id)) || '.');
  elsif kind = 'invite' then
    u := growth.user_of(growth_og.id);
    if u is null then return null; end if;
    return jsonb_build_object(
      'title', coalesce(accounts.display_name_of(u), 'A neighbour') || ' invites you to ' || coalesce(communities.name_of(accounts.community_of(u)), 'Calgary'),
      'description', 'Join your neighbours on MakeCalgaryTalk: share local news, answer the daily question and watch the town grow.');
  end if;
  return null;
end
$$;

revoke all on function growth.code_of(uuid) from public;
revoke all on function growth.user_of(text) from public;
revoke all on function growth.reward(uuid) from public;
revoke all on function growth.on_talk() from public;
revoke all on function public.growth_invite_preview(text) from public;
revoke all on function public.growth_claim(text) from public;
revoke all on function public.growth_me() from public;
revoke all on function public.growth_og(text, text) from public;
grant execute on function public.growth_invite_preview(text) to anon, authenticated;
grant execute on function public.growth_claim(text) to authenticated;
grant execute on function public.growth_me() to authenticated;
grant execute on function public.growth_og(text, text) to anon, authenticated;
