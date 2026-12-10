-- Module: talk — activity lookups other modules need (houses: Lv2 "first Talk", dormant vines)
-- and a resident's own posts ("my Talk", requirement.md v2.1 §7.3).

-- Internal: the last Calgary day the user wrote any Talk (post or comment), or null.
-- Later modules add their Talk (daily answers M3, guestbook M5) to this function.
create or replace function talk.last_talk_day(p_user uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select max(d) from (
    select max(calgary_day) as d from talk.posts where author_id = p_user and removed_at is null
    union all
    select max(calgary_day) from talk.comments where author_id = p_user and removed_at is null
  ) x
$$;

-- Internal: a resident's latest visible posts (newest first), for their house.
create or replace function talk.posts_by(p_user uuid, p_viewer uuid, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(talk.post_json(p, p_viewer) order by p.created_at desc, p.id desc), '[]'::jsonb)
  from (
    select * from talk.posts q
    where q.author_id = p_user and talk.visible(q, p_viewer) and q.group_id is null
    order by q.created_at desc, q.id desc
    limit least(greatest(coalesce(p_limit, 5), 1), 50)
  ) p
$$;

revoke all on function talk.last_talk_day(uuid) from public;
revoke all on function talk.posts_by(uuid, uuid, integer) from public;
grant execute on function talk.last_talk_day(uuid) to service_role;
grant execute on function talk.posts_by(uuid, uuid, integer) to service_role;
