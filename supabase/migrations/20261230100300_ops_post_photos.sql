-- Module: ops — the operator can remove only the photos of a post (requirement v2.35 §12.1, M14G).
create or replace function public.ops_moderate(kind text, item_id uuid, action text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  if kind not in ('post', 'listing', 'comment', 'entry', 'note') or action not in ('restore', 'remove', 'remove_photos')
     or (action = 'remove_photos' and kind <> 'post') then
    raise exception 'unknown moderation action' using errcode = '22023';
  end if;
  case kind
    when 'post' then if action = 'restore' then perform talk.restore_post(item_id);
                elsif action = 'remove_photos' then perform talk.remove_photos(item_id);
                else perform talk.remove_post(item_id); end if;
    when 'listing' then if action = 'restore' then perform market.restore_listing(item_id); else perform market.remove_listing(item_id); end if;
    when 'comment' then if action = 'restore' then perform talk.restore_comment(item_id); else perform talk.remove_comment(item_id); end if;
    when 'note' then if action = 'restore' then perform market.restore_note(item_id); else perform market.remove_note(item_id); end if;
    else if action = 'restore' then perform social.restore_entry(item_id); else perform social.remove_entry(item_id); end if;
  end case;
  perform ops.note(uid, kind || '.' || action, item_id::text, null);
  return public.ops_queue();
end
$$;
