-- Modules: social, market — delete IP hashes after 30 days (requirement.md §18; privacy.html).
-- Only Talk had a purge job, so guestbook entries and market listings kept their hashes for good.

create or replace function social.purge_ip_hashes()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update social.guestbook set ip_hash = null where ip_hash is not null and created_at < now() - common.ip_hash_retention();
$$;
revoke all on function social.purge_ip_hashes() from public;
grant execute on function social.purge_ip_hashes() to service_role;

create or replace function market.purge_ip_hashes()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update market.listings set ip_hash = null where ip_hash is not null and created_at < now() - common.ip_hash_retention();
$$;
revoke all on function market.purge_ip_hashes() from public;
grant execute on function market.purge_ip_hashes() to service_role;

select cron.schedule('social-purge-ip-hashes', '19 9 * * *', 'select social.purge_ip_hashes()');
select cron.schedule('market-purge-ip-hashes', '21 9 * * *', 'select market.purge_ip_hashes()');
