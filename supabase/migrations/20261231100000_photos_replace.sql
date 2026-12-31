-- Module: photos — changing the photos of an item (requirement v2.36 §7.2, M14G).
-- Internal: the item's photos become exactly these, in this order: photos it already has and the
-- owner's own stored, unused ones. The others are deleted. Returns how many are new.
create function photos.replace(p_owner uuid, p_kind text, p_item uuid, p_ids uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer := coalesce(cardinality(p_ids), 0);
  added integer;
  placed integer;
begin
  if n > photos.per_item() then
    raise exception 'a % has at most % photos', p_kind, photos.per_item() using errcode = '22023';
  end if;
  select count(*) into added from photos.files f where f.id = any (p_ids) and f.item_id is null;
  update photos.files f set item_kind = p_kind, item_id = p_item, position = o.n
    from unnest(p_ids) with ordinality o(id, n)
   where f.id = o.id and f.owner_id = p_owner and f.ready_at is not null
     and (f.item_id is null or (f.item_kind = p_kind and f.item_id = p_item));
  get diagnostics placed = row_count;
  if placed <> n then
    raise exception 'a photo is missing — add it again' using errcode = '22023';
  end if;
  delete from photos.files f where f.item_kind = p_kind and f.item_id = p_item and f.id <> all (coalesce(p_ids, '{}'));
  return added;
end
$$;
revoke all on function photos.replace(uuid, text, uuid, uuid[]) from public;
