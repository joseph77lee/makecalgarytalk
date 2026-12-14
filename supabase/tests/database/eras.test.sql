-- Module: eras — the era engine (requirement §5): thresholds and the teaser, the Railway Era reached
-- once at 50 residents and never lost, the Fort Era museum snapshot, the original-resident badge
-- only for residents who joined before, the arrival cutscene once per resident, "coming soon" for
-- unbuilt eras, the marketplace switch (§13.1), houses following the era, and anonymous reads.
begin;
select plan(30);

delete from eras.seen; delete from eras.museum; delete from eras.reached;
update eras.settings set market_override = null;
delete from social.items; delete from social.badges; delete from materials.entries; delete from accounts.profiles;

-- Residents are added in batches; `early` joined during the Fort Era, `late` after the railway came.
create temporary table people (id uuid, tag text) on commit drop;
grant all on people to authenticated, anon;
create or replace function pg_temp.add_residents(n integer, tag text) returns void language plpgsql as $$
declare i integer; u uuid;
begin
  for i in 1..n loop
    u := gen_random_uuid();
    insert into auth.users (id, aud, role, email, created_at, updated_at) values (u, 'authenticated', 'authenticated', u || '@e.local', now(), now());
    insert into accounts.profiles (user_id, display_name, community_code, created_at) values (u, 'Res ' || i, 'MAH', clock_timestamp());
    insert into people values (u, tag);
  end loop;
end $$;

select is((select count(*)::int from eras.eras), 8, 'eight eras (§5.1)');
select is((select threshold from eras.eras where key = 'railway'), 50, 'the Railway Era at 50 residents');
select is((select teaser_from from eras.eras where key = 'railway'), 30, 'its teaser from 30');

-- No one yet: the Fort Era
select is(public.eras_status() -> 'era' ->> 'key', 'fort', 'the city starts in the Fort Era');
select is((public.eras_status() -> 'next' ->> 'left')::int, 50, '50 residents to the railway');
select is((public.eras_status() -> 'next' ->> 'teaser')::boolean, false, 'no teaser yet');
select is((public.eras_status() ->> 'market_open')::boolean, false, 'the marketplace is closed in the Fort Era');

-- 30 residents: the teaser
select pg_temp.add_residents(30, 'early');
select is((public.eras_status() -> 'next' ->> 'teaser')::boolean, true, 'the railway teaser shows from 30 residents');
select is((public.eras_status() -> 'next' ->> 'left')::int, 20, '20 to go');
select is((select count(*)::int from eras.museum), 0, 'no museum before a transition');

-- 49 then 50: the Railway Era arrives once
select pg_temp.add_residents(19, 'early');
select is(public.eras_status() -> 'era' ->> 'key', 'fort', '49 residents is still the Fort Era');
select pg_temp.add_residents(1, 'early');
select is(public.eras_status() -> 'era' ->> 'key', 'railway', '50 residents bring the Railway Era');
select public.eras_status();
select is((select count(*)::int from eras.reached where era = 2), 1, 'reached once (reading again records nothing new)');
select is((select residents from eras.reached where era = 2), 50, 'with the count at that moment');
select is((select jsonb_array_length(snapshot -> 'houses') from eras.museum where era = 1), 50, 'the Fort Era museum holds the whole settlement');
select ok((select not exists (select 1 from eras.museum m, jsonb_array_elements(m.snapshot -> 'houses') h where h ? 'mine')), 'the snapshot keeps nobody''s "mine"');
select is((public.eras_status() -> 'museum' -> 0 ->> 'key'), 'fort', 'the museum lists the Fort Era');
select is(public.eras_museum('fort') ->> 'name', 'Fort Era', 'and serves its snapshot');
select is((public.eras_status() ->> 'market_open')::boolean, true, 'the marketplace opens with the railway (§13.1)');
select is(houses.current_era(), 'railway', 'houses follow the era');

-- A resident who joins now is not an original Fort Era resident
select pg_temp.add_residents(1, 'late');
select social.award(id) from people;
select is((select count(*)::int from social.badges b join people p on p.id = b.user_id where b.badge = 'original_fort' and p.tag = 'early'), 50, 'every Fort Era resident is an original resident');
select is((select count(*)::int from social.badges b join people p on p.id = b.user_id where b.badge = 'original_fort' and p.tag = 'late'), 0, 'a resident who came with the railway is not');
select is((select count(*)::int from social.items where item = 'fort_plaque'), 50, 'each with a Fort Era plaque');

-- The arrival cutscene: once, for residents who were here before
select set_config('test.early', (select id::text from people where tag = 'early' limit 1), true);
select set_config('test.late', (select id::text from people where tag = 'late' limit 1), true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.early'), 'role', 'authenticated')::text, true);
select is((public.eras_status() -> 'arrival' ->> 'key'), 'railway', 'an early resident has the railway''s arrival to watch');
select public.eras_mark_seen(2);
select is(public.eras_status() -> 'arrival', 'null'::jsonb, 'once');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.late'), 'role', 'authenticated')::text, true);
select is(public.eras_status() -> 'arrival', 'null'::jsonb, 'a resident who came after does not watch it');
reset role;

-- Never backward: residents leave, the era stays
delete from accounts.profiles where user_id in (select id from people limit 20);
select is(public.eras_status() -> 'era' ->> 'key', 'railway', 'the Railway Era stays when residents leave');

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(public.eras_status() -> 'era' ->> 'key', 'railway', 'anon reads the era');
select throws_ok($$ select public.eras_mark_seen(2) $$, '42501', null, 'anon cannot mark an arrival seen');
reset role;

-- The operator's switch overrides the default
update eras.settings set market_override = false;
select is((public.eras_status() ->> 'market_open')::boolean, false, 'the operator can keep the marketplace closed');

select * from finish();
rollback;
