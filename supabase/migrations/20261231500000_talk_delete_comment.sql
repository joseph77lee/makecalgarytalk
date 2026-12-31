-- Module: talk — deleting one's own comment; suspended accounts never count toward hiding
-- (requirement v2.40 §7.2, §12.1; M14G).
alter table talk.comments add column deleted_by_author_at timestamptz;
create index comments_deleted on talk.comments (deleted_by_author_at) where deleted_by_author_at is not null;

-- Works while suspended, like deleting a post. A comment that reports have hidden waits for the operator.
create function public.talk_delete_comment(comment_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c talk.comments;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into c from talk.comments x where x.id = talk_delete_comment.comment_id for update;
  if not found or c.author_id <> uid or c.hidden_at is not null then raise exception 'comment not found' using errcode = 'P0002'; end if;
  if c.removed_at is null then
    perform talk.remove_comment(c.id);
    update talk.comments set deleted_by_author_at = now() where id = c.id;
  end if;
  return jsonb_build_object('deleted', true);
end
$$;
comment on function public.talk_delete_comment(uuid) is
  'Deletes my own comment: gone at once, its Materials taken back, the text erased after 30 days.';
revoke all on function public.talk_delete_comment(uuid) from public, anon;
grant execute on function public.talk_delete_comment(uuid) to authenticated;

-- The daily job `talk-purge-deleted-posts` erases both.
create or replace function talk.purge_deleted_posts()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from talk.posts where deleted_by_author_at < now() - interval '30 days';
  delete from talk.comments where deleted_by_author_at < now() - interval '30 days';
$$;

-- Posts, comments, guestbook entries, 👍 notes and listings all ask this.
create or replace function talk.qualified_reporter(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (accounts.blocking(p_user)).id is null
     and (accounts.is_verified(p_user)
          or (talk.is_established(p_user) and accounts.created_at_of(p_user) <= now() - interval '7 days'))
$$;

-- Only change: `qualified` comes from the shared rule above.
CREATE OR REPLACE FUNCTION public.talk_report(post_id uuid, reason text, details text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  more text := common.report_details(talk_report.details);
  uid uuid := auth.uid();
  lim record;
  today date := common.calgary_day(now());
  p talk.posts;
  qualified boolean;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into lim from talk.limits();
  select * into p from talk.posts where id = post_id;
  if not found or not talk.visible(p, uid) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if p.author_id = uid then
    raise exception 'you cannot report your own post' using errcode = '22023';
  end if;
  if reason not in ('spam', 'personal_info', 'hate', 'graphic', 'other') then
    raise exception 'unknown report reason' using errcode = '22023';
  end if;
  -- Once per version: an edited post can be reported again.
  if exists (select 1 from talk.reports r where r.post_id = p.id and r.reporter_id = uid and (p.edited_at is null or r.created_at > p.edited_at)) then
    return jsonb_build_object('reported', true);
  end if;
  if (select count(*) from talk.reports r where r.reporter_id = uid and r.calgary_day = today) >= lim.reports_per_day then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  qualified := talk.qualified_reporter(uid);
  insert into talk.reports (post_id, reporter_id, reason, qualified, calgary_day, body_seen, details, listed)
  values (p.id, uid, reason, qualified, today, p.body, more, talk.urgent_report(talk_report.reason, uid))
  on conflict on constraint reports_pkey do update
    set reason = excluded.reason, qualified = excluded.qualified, calgary_day = excluded.calgary_day,
        body_seen = excluded.body_seen, details = excluded.details, listed = excluded.listed, created_at = clock_timestamp();
  if p.hidden_at is null
     and (select count(*) from talk.reports r where r.post_id = p.id and r.qualified) >= lim.hide_reports then
    update talk.posts set hidden_at = now() where id = p.id;
  end if;
  -- Urgent about the photos: one report hides them (not the text) until the operator has looked, once.
  if reason in ('graphic', 'personal_info') and (accounts.blocking(uid)).id is null then
    update talk.posts q set photos_hidden_at = now()
     where q.id = p.id and q.photos_hidden_at is null and q.photos_checked_at is null
       and jsonb_array_length(photos.ids('post', q.id)) > 0;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;
