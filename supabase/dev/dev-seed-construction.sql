-- LOCAL DEVELOPMENT ONLY: a finished settlement building, one under construction and a union hall.
select construction.tick(true);
-- Settlement: BNF residents vote, the vote closes, the building completes.
insert into construction.ballots (vote_id, user_id, option)
select v.id, m.user_id, v.options -> 0 ->> 'key' from construction.votes v, accounts.profiles m where v.polity = 'settlement' and v.closed_at is null and m.community_code = 'BNF';
update construction.votes set closes_at = now() - interval '1 minute' where polity = 'settlement' and closed_at is null;
select construction.tick(true);
insert into materials.entries (user_id, amount, reason, ref, calgary_day)
select m.user_id, 80, 'post', gen_random_uuid(), common.calgary_day(now()) from accounts.profiles m where m.community_code in ('BNF', 'DOV');
select construction.tick(true);
-- The next settlement vote closes too and starts the second building (40 Materials in).
insert into construction.ballots (vote_id, user_id, option)
select v.id, m.user_id, v.options -> 1 ->> 'key' from construction.votes v, accounts.profiles m where v.polity = 'settlement' and v.closed_at is null and m.community_code = 'DOV';
update construction.votes set closes_at = now() - interval '1 minute' where polity = 'settlement' and closed_at is null;
select construction.tick(true);
insert into materials.entries (user_id, amount, reason, ref, calgary_day)
select m.user_id, 30, 'comment', gen_random_uuid(), common.calgary_day(now()) from accounts.profiles m where m.community_code = 'BNF';
select polity, key, name, goal, completed_day from construction.projects order by polity, created_at;
select polity, kind, closed_at is null as open from construction.votes order by polity, opened_at;
