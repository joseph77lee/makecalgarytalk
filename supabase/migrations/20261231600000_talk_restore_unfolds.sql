-- Module: talk — a restored post is no longer folded for the residents who reported it (requirement v2.43 §12.1).
-- `i_reported` stays (the button reads "Reported"); `i_folded` says whether the post is folded for the viewer.
alter table talk.posts add column restored_at timestamptz;

-- Posts restored before this: checked by the operator with their photos still there (Remove photos drops them).
update talk.posts p set restored_at = p.photos_checked_at
 where p.photos_checked_at is not null and p.removed_at is null and jsonb_array_length(photos.ids('post', p.id)) > 0;

CREATE OR REPLACE FUNCTION talk.restore_post(p_post uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update talk.posts set hidden_at = null, photos_hidden_at = null, photos_checked_at = now(), restored_at = clock_timestamp() where id = p_post and removed_at is null;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  -- Restored: earlier reports no longer count toward hiding it again.
  update talk.reports set qualified = false, listed = false where post_id = p_post;
end
$function$;

CREATE OR REPLACE FUNCTION talk.post_json(p talk.posts, p_viewer uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'source_url', p.source_url,
    -- Hidden photos: only their author still gets them.
    'photos', case when p.photos_hidden_at is null or coalesce(p.author_id = p_viewer, false) then photos.ids('post', p.id) else '[]'::jsonb end,
    'photos_hidden', p.photos_hidden_at is not null,
    'edited', p.edited_at is not null,
    -- An edited post can be reported again.
    'i_reported', exists (select 1 from talk.reports r where r.post_id = p.id and r.reporter_id = p_viewer and (p.edited_at is null or r.created_at > p.edited_at)),
    -- Folded for its reporter until the operator restores it; a report sent after that folds it again.
    'i_folded', exists (select 1 from talk.reports r where r.post_id = p.id and r.reporter_id = p_viewer
      and (p.edited_at is null or r.created_at > p.edited_at) and (p.restored_at is null or r.created_at > p.restored_at))
  )
$function$;
