-- Module: admin — visitor help and visitor-only reports on the dashboard (requirement.md v1.54 §21).
--
--   * visitor_help: the daily visitor help limit (an operator setting in gamecore.settings) and
--     the community-days of the last 14 days that reached it.
--   * visitor_reported: visible posts that visitors alone reported to 3+ points (not hidden by
--     those reports, §14), for the operator to look at.

-- gamecore interface: community-days in a window where Visitors used the whole daily limit.
create function gamecore.visitor_limit_days(p_from date, p_to date)
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'day', x.day, 'actions', x.n)
                            order by x.day desc, c.name), '[]'::jsonb)
  from (
    select a.community_id, a.calgary_day as day, count(*)::integer as n
    from gamecore.actions a
    where a.visitor and a.calgary_day between p_from and p_to
    group by a.community_id, a.calgary_day
    having count(*) >= gamecore.visitor_help_limit()
  ) x
  join gamecore.communities c on c.id = x.community_id
$$;
revoke all on function gamecore.visitor_limit_days(date, date) from public, anon, authenticated;

create or replace function admin.dashboard_at(p_uid uuid, p_days integer, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_today date := common.calgary_day(p_now);
  v_days integer := least(greatest(coalesce(p_days, 28), 1), 120);
  v_from date := v_today - (v_days - 1);
begin
  if not admin.is_operator(p_uid) then
    raise exception 'operators only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'today', v_today,
    'days', analytics.daily(v_from, v_today, v_today),
    'communities_7d', analytics.community_visits(v_today - 6, v_today, 20),
    'spikes', admin.verification_spikes(v_today - 13, v_today),
    'email_updates', identity.email_updates_count(),
    'visitor_help', jsonb_build_object(
      'limit', gamecore.visitor_help_limit(),
      'reached', gamecore.visitor_limit_days(v_today - 13, v_today)
    ),
    'visitor_reported', posts.visitor_reported(p_now)
  );
end;
$$;
revoke all on function admin.dashboard_at(uuid, integer, timestamptz) from public, anon, authenticated;

comment on function public.admin_dashboard(integer) is
  'Operators only: {today, days: [{day, visitors, new_visitors, first_action_pct, d1_pct, d7_pct, shares, invite_visits}], '
  'communities_7d: [{code, name, visitors}], spikes: [{code, name, day, verifications, usual}], email_updates, '
  'visitor_help: {limit, reached: [{code, name, day, actions}]}, visitor_reported: [{id, community_id, kind, body, posted_on, points}]}.';
