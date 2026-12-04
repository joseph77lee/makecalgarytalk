-- LOCAL DEVELOPMENT ONLY: undo supabase/snippets/full_city.sql. Drops every snapshot and
-- rebuilds the real ones (communities with residents); the others are rebuilt when opened.
delete from gamecore.community_snapshots;
select gamecore.refresh_snapshots() as rebuilt;
