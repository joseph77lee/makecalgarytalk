-- Module: social — the return summary counts new comments on my posts (requirement v2.46 §14).
-- Most answers come the same day, after I have left, so comments, Helpful and guestbook notes count
-- from the moment of my last visit, not from the next day (visitors have no time, only a day). That moment stays private: only my own summary uses it.

alter table social.seen add column last_at timestamptz;

-- Who wrote each comment on a resident's posts since a moment (their own and removed ones left out).
create function talk.commenters_since(p_author uuid, p_since timestamptz)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.author_id from talk.comments c join talk.posts p on p.id = c.post_id
  where p.author_id = p_author and p.removed_at is null
    and c.author_id <> p_author and c.removed_at is null and c.created_at > p_since
$$;
revoke all on function talk.commenters_since(uuid, timestamptz) from public;

create or replace function public.social_return_summary()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := common.calgary_day(now());
  since date;
  since_at timestamptz;
  house uuid;
  result jsonb;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  -- Before this column: from the day after the last visit, like the other counts.
  select last_day, coalesce(last_at, common.calgary_day_start(last_day + 1)) into since, since_at from social.seen where user_id = uid;
  insert into social.seen (user_id, last_day, last_at) values (uid, today, now())
  on conflict (user_id) do update set last_day = excluded.last_day, last_at = excluded.last_at;
  if since is null or since >= today then
    return jsonb_build_object('show', false);
  end if;
  house := houses.house_of(uid);
  result := jsonb_build_object(
    'show', true,
    'days_away', today - since,
    'new_posts', (select count(*) from talk.board_count_since(since)),
    'comments', (select count(*) from talk.commenters_since(uid, since_at) a
                 where not exists (select 1 from social.blocks b where b.owner_id = uid and b.blocked_id = a)),
    'helpful_received', (select coalesce(sum(amount), 0) from materials.entries
                         where user_id = uid and reason = 'helpful_received' and amount > 0 and created_at > since_at),
    'visitors', (select count(distinct visitor_id) from social.visits v where v.house_id = house and v.calgary_day > since),
    'guestbook', (select count(*) from social.guestbook g where g.house_id = house and g.removed_at is null and g.created_at > since_at),
    'new_neighbours', (select count(*) from houses.houses h where h.created_at > common.calgary_day_start(since + 1)
                       and accounts.community_of(h.user_id) = accounts.community_of(uid) and h.user_id <> uid)
  );
  return result;
end
$$;
