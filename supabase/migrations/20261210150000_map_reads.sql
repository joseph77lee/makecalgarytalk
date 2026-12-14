-- Reads for the Fort Era map (requirement.md v2.1 §5.1 era progress, §7.1, §8.1 signposts, §9, §10.2).

-- Module accounts: registered residents (signed up with a community) — the era progress counts them.
create or replace function public.accounts_resident_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::integer from accounts.profiles where community_code is not null and display_name is not null $$;

revoke all on function public.accounts_resident_count() from public;
grant execute on function public.accounts_resident_count() to anon, authenticated;

-- Module houses: every resident's house for the settlement, oldest first (the map places houses
-- in this order so a new house never moves an older one). Creates missing house rows.
create or replace function public.houses_settlement()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into houses.houses (user_id)
  select p.user_id from accounts.profiles p
  where p.community_code is not null and p.display_name is not null
    and not exists (select 1 from houses.houses h where h.user_id = p.user_id)
  on conflict (user_id) do nothing;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'community_code', p.community_code,
      'owner_name', p.display_name,
      'level', houses.level_of(h.user_id),
      'colour', case when houses.level_of(h.user_id) >= 3 then h.colour end,
      'dormant', houses.is_dormant(h.user_id),
      'lanterns', questions.streak_of(h.user_id),
      'slot_seed', houses.slot_seed(h.id),
      'mine', coalesce(h.user_id = auth.uid(), false)
    ) order by h.created_at, h.id)
    from houses.houses h
    join accounts.profiles p on p.user_id = h.user_id
    where p.community_code is not null and p.display_name is not null
  ), '[]'::jsonb);
end
$$;

comment on function public.houses_settlement() is
  'All residents'' houses for the map (oldest first): community, owner, level, colour, vines, lanterns, placement seed, mine.';

revoke all on function public.houses_settlement() from public;
grant execute on function public.houses_settlement() to anon, authenticated;

-- Module talk: (community, place, day) of visible answers that name a place, in the last p_days.
create or replace function talk.places_named(p_days integer)
returns table (community_code text, place_name text, calgary_day date)
language sql
stable
security definer
set search_path = ''
as $$
  select p.community_code, p.place_name, p.calgary_day
  from talk.posts p
  where p.place_name is not null and p.removed_at is null and p.hidden_at is null
    and p.calgary_day >= common.calgary_day(now()) - p_days
$$;

-- Module questions: signposts — public places named in answers, up to 3 per community (last 90 days).
create or replace function public.questions_signposts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('community_code', community_code, 'place_name', place_name)
                            order by community_code, place_name), '[]'::jsonb)
  from (
    select community_code, place_name,
           row_number() over (partition by community_code order by max(calgary_day) desc, place_name) as n
    from talk.places_named(90)
    group by community_code, place_name
  ) x
  where n <= 3
$$;

revoke all on function talk.places_named(integer) from public;
revoke all on function public.questions_signposts() from public;
grant execute on function public.questions_signposts() to anon, authenticated;

-- Module talk: how many posts in the stream are newer than the one I saw last (badge on Fort Calgary).
create or replace function public.talk_new_count(seen_post uuid default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from talk.posts q
  where talk.visible(q, auth.uid()) and q.group_id is null
    and (seen_post is null
         or q.created_at > coalesce((select created_at from talk.posts where id = seen_post), '-infinity'::timestamptz))
$$;

revoke all on function public.talk_new_count(uuid) from public;
grant execute on function public.talk_new_count(uuid) to anon, authenticated;
