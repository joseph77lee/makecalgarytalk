-- Module: construction — union villages removed (requirement.md v2.5): no union polity and no
-- union hall. Polities are the fort settlement and each independent village.

create or replace function construction.tick(p_force boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  pol record;
  pr construction.projects;
  v construction.votes;
  win text;
  win_name text;
  opt record;
  top uuid;
  week integer := (common.calgary_day(now()) - date '2026-01-05') / 7;
begin
  if not p_force and exists (select 1 from construction.ticked where at > now() - interval '60 seconds') then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('construction.tick'));
  insert into construction.ticked (id, at) values (true, now()) on conflict (id) do update set at = excluded.at;
  perform communities.refresh(p_force);

  for pol in select * from communities.polities() loop
    -- Completion.
    select * into pr from construction.projects where polity = pol.polity and completed_at is null;
    if found and construction.earned(pr) >= pr.goal then
      select e.user_id into top
      from materials.earned_since(array(select construction.residents(pol.polity, true)), pr.started_at) e
      order by e.total desc, e.user_id limit 1;
      update construction.projects
      set completed_at = now(), completed_day = common.calgary_day(now()), top_contributor = top
      where id = pr.id;
    end if;

    -- Close a due vote; the winner starts construction at the close (Monday 00:00 Calgary).
    select * into v from construction.votes where polity = pol.polity and closed_at is null;
    if found and v.closes_at <= now() then
      select b.option into win
      from construction.ballots b
      join lateral (select (o ->> 'name') as name, ord from jsonb_array_elements(v.options) with ordinality as t(o, ord) where o ->> 'key' = b.option) o on true
      where b.vote_id = v.id
      group by b.option
      order by count(*) desc, min(o.ord)
      limit 1;
      update construction.votes set closed_at = now(), winner = win where id = v.id;
      if win is not null and not exists (select 1 from construction.projects where polity = pol.polity and completed_at is null) then
        select o ->> 'name' into win_name from jsonb_array_elements(v.options) o where o ->> 'key' = win;
        insert into construction.projects (polity, key, name, goal, vote_id, started_at)
        select pol.polity, c.key, win_name, c.goal, v.id, v.closes_at from construction.catalogue c where c.key = win
        on conflict do nothing;
      end if;
    end if;

    -- Open this week's vote when nothing is being built and no vote is open.
    if not exists (select 1 from construction.votes where polity = pol.polity and closed_at is null)
       and not exists (select 1 from construction.projects where polity = pol.polity and completed_at is null) then
      select * into opt from construction.options_for(pol.polity, pol.personas, pol.landmark, week);
      if opt.options is not null and jsonb_array_length(opt.options) >= 2 then
        insert into construction.votes (polity, kind, options, closes_at)
        values (pol.polity, opt.kind, opt.options, construction.week_close(now()));
      end if;
    end if;
  end loop;
end
$$;


delete from construction.ballots b using construction.votes v where b.vote_id = v.id and v.polity like 'u:%';
delete from construction.votes where polity like 'u:%';
delete from construction.projects where polity like 'u:%' or key = 'union_hall';
delete from construction.catalogue where key = 'union_hall';
alter table construction.catalogue drop constraint if exists catalogue_kind_check;
alter table construction.catalogue add constraint catalogue_kind_check check (kind in ('fort', 'village', 'persona', 'landmark'));
