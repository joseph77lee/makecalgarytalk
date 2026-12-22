-- Module: ops — market metrics for the Karrot-style flow (requirement.md v2.17 §20.3): listings completed
-- with a neighbour and trades reviewed per day, and market flags (👍 inside a small group, "Not me" taps,
-- repeated no-show reports). Read through the market module's functions.

create or replace function public.ops_metrics(days integer default 14)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
  n integer := greatest(1, least(coalesce(days, 14), 90));
  crier uuid := talk.crier_id();
begin
  perform ops.require_operator();
  return jsonb_build_object(
    'today', today,
    'residents', public.accounts_resident_count(),
    -- Sign-ups (30 days, not today) who answered the first question.
    'first_talk', (
      select jsonb_build_object('signups', count(*),
                                'answered', count(*) filter (where exists (
                                  select 1 from talk.posts q where q.author_id = p.user_id and q.question_code = 'WELCOME' and q.removed_at is null)))
      from accounts.profiles p
      where p.community_code is not null and p.user_id <> crier
        and common.calgary_day(p.created_at) between today - 30 and today - 1),
    -- Residents who signed up 8–37 days ago and came back 7 or more days later.
    'return_7', (
      select jsonb_build_object('cohort', count(*),
                                'returned', count(*) filter (where exists (
                                  select 1 from accounts.seen s where s.user_id = p.user_id
                                    and s.calgary_day >= common.calgary_day(p.created_at) + 7)))
      from accounts.profiles p
      where p.community_code is not null and p.user_id <> crier
        and common.calgary_day(p.created_at) between today - 37 and today - 8),
    'independent_villages', (select count(*) from communities.stages s where s.stage not in ('flag', 'alley')),
    'paying', null,
    -- Residents to look at: 👍 inside a small group, "Not me" taps, repeated no-show reports (§13.3 v2.17).
    'market_flags', market.trade_flags(),
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'visits', coalesce((select e.n from ops.events e where e.calgary_day = d.day and e.kind = 'visit'), 0),
        'signups', (select count(*) from accounts.profiles p where p.community_code is not null and p.user_id <> crier and common.calgary_day(p.created_at) = d.day),
        'seen', (select count(*) from accounts.seen s where s.calgary_day = d.day),
        'posts', (select count(*) from talk.posts q where q.calgary_day = d.day and q.question_code is null and q.author_id <> crier and q.removed_at is null),
        'answers', (select count(*) from talk.posts q where q.calgary_day = d.day and q.question_code is not null and q.removed_at is null),
        'comments', (select count(*) from talk.comments c where c.calgary_day = d.day and c.removed_at is null),
        'market_posts', (select count(*) from market.listings l where l.calgary_day = d.day and l.removed_at is null),
        -- Listings completed with a neighbour that day, and trades reviewed that day (§20.3 v2.17).
        'trades', (market.trade_day_counts(d.day) ->> 'completed')::integer,
        'trades_reviewed', (market.trade_day_counts(d.day) ->> 'reviewed')::integer,
        'writers', (select count(*) from talk.activity a where a.calgary_day = d.day)
      ) order by d.day desc)
      from (select today - i as day from generate_series(0, n - 1) i) d
    )
  );
end
$$;

revoke all on function public.ops_metrics(integer) from public;
grant execute on function public.ops_metrics(integer) to authenticated;
