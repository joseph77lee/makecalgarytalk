-- Module: photos — photo files for every module that shows them (requirement v2.35 §7.2, §13.3; M14G).
--  * One table and one public Storage bucket `photos` with random names; clients can neither write
--    nor list it. The Edge Function `photos-upload` checks each file and removes its metadata.
--  * A module decides who may upload (`<module>_photo_begin`) and attaches photos to its own item.
--  * Deleting a row queues its files; the Edge Function `photos-clean` deletes them.
create schema if not exists photos;
revoke all on schema photos from public;

create table photos.files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  -- Null until the item is posted; photos never posted go after a day.
  item_kind text check (item_kind in ('listing', 'post')),
  item_id uuid,
  position smallint,
  -- Null until the checked file is stored.
  ready_at timestamptz,
  created_at timestamptz not null default now(),
  check ((item_kind is null) = (item_id is null))
);
alter table photos.files enable row level security;
create index files_item on photos.files (item_kind, item_id, position) where item_id is not null;
create index files_owner on photos.files (owner_id, created_at);

create table photos.trash (
  photo_id uuid primary key,
  created_at timestamptz not null default now()
);
alter table photos.trash enable row level security;

create function photos.per_item() returns integer language sql immutable set search_path = '' as $$ select 4 $$;
create function photos.uploads_per_day() returns integer language sql immutable set search_path = '' as $$ select 60 $$;

create function photos.on_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into photos.trash (photo_id) values (old.id) on conflict do nothing;
  return null;
end
$$;
create trigger file_deleted after delete on photos.files for each row execute function photos.on_deleted();

-- Internal: an upload starts; the calling module has already checked that this resident may.
create function photos.begin(p_owner uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  photo uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('photos:' || p_owner::text, 0));
  if (select count(*) from photos.files f where f.owner_id = p_owner and f.created_at > now() - interval '24 hours') >= photos.uploads_per_day() then
    raise exception 'that is enough photos for today' using errcode = '54000';
  end if;
  insert into photos.files (owner_id) values (p_owner) returning id into photo;
  return photo;
end
$$;

-- Internal: puts the owner's own stored, unused photos on an item, in the order given.
create function photos.attach(p_owner uuid, p_kind text, p_item uuid, p_ids uuid[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer := coalesce(cardinality(p_ids), 0);
  attached integer;
begin
  if n > photos.per_item() then
    raise exception 'a % has at most % photos', p_kind, photos.per_item() using errcode = '22023';
  end if;
  update photos.files f set item_kind = p_kind, item_id = p_item, position = o.n
    from unnest(p_ids) with ordinality o(id, n)
   where f.id = o.id and f.owner_id = p_owner and f.item_id is null and f.ready_at is not null;
  get diagnostics attached = row_count;
  if attached <> n then
    raise exception 'a photo is missing — add it again' using errcode = '22023';
  end if;
end
$$;

create function photos.ids(p_kind text, p_item uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(f.id order by f.position), '[]'::jsonb) from photos.files f where f.item_kind = p_kind and f.item_id = p_item
$$;

create function photos.drop_item(p_kind text, p_item uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$ delete from photos.files f where f.item_kind = p_kind and f.item_id = p_item $$;

create function photos.purge_unused()
returns void
language sql
volatile
security definer
set search_path = ''
as $$ delete from photos.files f where f.item_id is null and f.created_at < now() - interval '24 hours' $$;
select cron.schedule('photos-purge-unused', '35 * * * *', 'select photos.purge_unused()');

-- Edge Functions only: the checked file is stored / files to delete / files deleted.
create function public.photos_ready(photo_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$ update photos.files f set ready_at = now() where f.id = photo_id and f.ready_at is null $$;

create function public.photos_trash(batch integer default 100)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(array_agg(x.photo_id), '{}') from (select t.photo_id from photos.trash t order by t.created_at limit least(greatest(batch, 1), 500)) x $$;

create function public.photos_trashed(photo_ids uuid[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$ delete from photos.trash t where t.photo_id = any (photo_ids) $$;

revoke all on all functions in schema photos from public;
revoke all on function public.photos_ready(uuid) from public, anon, authenticated;
revoke all on function public.photos_trash(integer) from public, anon, authenticated;
revoke all on function public.photos_trashed(uuid[]) from public, anon, authenticated;
grant execute on function public.photos_ready(uuid), public.photos_trash(integer), public.photos_trashed(uuid[]) to service_role;
grant execute on function photos.purge_unused() to service_role;

-- The bucket. Postgres without the Storage service (CI database job) has no such table or columns.
do $do$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('photos', 'photos', true, 800000, '{image/jpeg}')
      on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types$q$;
    -- The bucket of M14F, never used in production; kept only where it still holds files.
    perform set_config('storage.allow_delete_query', 'true', true);
    execute $q$delete from storage.buckets b where b.id = 'market-photos' and not exists (select 1 from storage.objects o where o.bucket_id = b.id)$q$;
    perform set_config('storage.allow_delete_query', 'false', true);
  end if;
end
$do$;
