-- Module: news — the Calgary Board (requirement.md v1.59 §9, §11): operator announcements for
-- everyone, kinds and dates, written only by operators.
-- Calgary days (UTC-6 year-round): noon is 18:00Z.
begin;
select plan(12);

delete from news.announcements;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000c01', 'op@test.local'), ('00000000-0000-4000-8000-000000000c02', 'player@test.local');
insert into admin.operators (user_id) values ('00000000-0000-4000-8000-000000000c01');
create function pg_temp.op() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000c01'::uuid $$;
create function pg_temp.at(day date) returns timestamptz language sql as $$ select (day::text || 'T18:00:00Z')::timestamptz $$;

select is(news.admin_save_at(pg_temp.op(), null, 'party', 'Hi', '', date '2026-12-10', null) ->> 'problem', 'kind', 'a known kind only');
select is(news.admin_save_at(pg_temp.op(), null, 'event', '  ', '', date '2026-12-10', null) ->> 'problem', 'title', 'a title is needed');
select is(news.admin_save_at(pg_temp.op(), null, 'event', 'Skate night', '', date '2026-12-10', date '2026-12-09') ->> 'problem', 'dates', 'ends before it starts');
select is((news.admin_save_at(pg_temp.op(), null, 'event', 'Skate night', 'Bring a friend', date '2026-12-10', date '2026-12-12') ->> 'ok')::boolean, true, 'an event with dates');
select news.admin_save_at(pg_temp.op(), null, 'maintenance', 'Short break', '', date '2026-12-11', null);

select is(jsonb_array_length(news.board_at(pg_temp.at('2026-12-09'))), 0, 'nothing before it starts');
select is(news.board_at(pg_temp.at('2026-12-11')) -> 0 ->> 'kind', 'maintenance', 'newest first, with its kind');
select is(jsonb_array_length(news.board_at(pg_temp.at('2026-12-11'))), 2, 'both showing');
select is(jsonb_array_length(news.board_at(pg_temp.at('2026-12-13'))), 1, 'the event is gone after its end date');
select news.admin_end_at(pg_temp.op(), (select id from news.announcements where kind = 'maintenance'), pg_temp.at('2026-12-13'));
select is(jsonb_array_length(news.board_at(pg_temp.at('2026-12-13'))), 0, 'taken down: gone at once');
select is(jsonb_array_length(news.admin_list_at(pg_temp.op())), 2, 'the operator still sees every announcement');

select throws_ok($$ select news.admin_save_at('00000000-0000-4000-8000-000000000c02', null, 'notice', 'Hello', '', date '2026-12-10', null) $$, '42501', null, 'players cannot write');
set local role anon;
select lives_ok($$ select public.news_calgary_board() $$, 'anyone can read the board');
reset role;

select * from finish();
rollback;
