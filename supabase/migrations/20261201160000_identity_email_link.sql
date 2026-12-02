-- Module: identity — linking an account by email (requirement.md v1.55 §6.1, §18).
--
-- Players without Google link their anonymous account with an email link (no password): the app
-- asks Supabase Auth to add the email (`updateUser({ email })`), Auth sends a confirmation link,
-- and opening it turns the anonymous account into a permanent one (same user id, nothing lost).
-- Disposable email domains are refused: the app checks first (`identity_check_link_email`), and an
-- account whose only identity is an email on such a domain never counts as linked, so the check
-- cannot be skipped. The email is used only to sign in and keep the account (§18).

create table identity.disposable_domains (
  domain text primary key check (domain = lower(domain))
);
alter table identity.disposable_domains enable row level security;
revoke all on identity.disposable_domains from public, anon, authenticated;

-- Common disposable / throwaway mail domains (operators add more with SQL).
insert into identity.disposable_domains (domain) values
  ('10minutemail.com'), ('10minutemail.net'), ('20minutemail.com'), ('33mail.com'), ('anonbox.net'),
  ('burnermail.io'), ('byom.de'), ('discard.email'), ('discardmail.com'), ('dispostable.com'),
  ('dropmail.me'), ('emailondeck.com'), ('fakeinbox.com'), ('fakemail.net'), ('getairmail.com'),
  ('getnada.com'), ('guerrillamail.biz'), ('guerrillamail.com'), ('guerrillamail.de'), ('guerrillamail.info'),
  ('guerrillamail.net'), ('guerrillamail.org'), ('guerrillamailblock.com'), ('harakirimail.com'), ('incognitomail.org'),
  ('inboxbear.com'), ('jetable.org'), ('mail-temp.com'), ('mail.tm'), ('mailcatch.com'),
  ('maildrop.cc'), ('mailinator.com'), ('mailinator.net'), ('mailnesia.com'), ('mailpoof.com'),
  ('mintemail.com'), ('moakt.com'), ('mohmal.com'), ('mytemp.email'), ('mytrashmail.com'),
  ('nada.email'), ('throwawaymail.com'), ('sharklasers.com'), ('spam4.me'), ('spambog.com'),
  ('spamgourmet.com'), ('temp-mail.io'), ('temp-mail.org'), ('tempail.com'), ('tempinbox.com'),
  ('tempmail.com'), ('tempmail.dev'), ('tempmail.net'), ('tempmailo.com'), ('tempr.email'),
  ('trash-mail.com'), ('trashmail.com'), ('trashmail.de'), ('trashmail.net'), ('wegwerfmail.de'),
  ('yopmail.com'), ('yopmail.fr'), ('yopmail.net'), ('emailfake.com'), ('crazymailing.com');

-- What is wrong with an email for linking, or null: `format` (not an address) or `disposable`.
create function identity.email_problem(p_email text)
returns text
language sql stable set search_path = ''
as $$
  select case
    when p_email is null or length(p_email) > 254 or btrim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'format'
    when exists (
      select 1 from identity.disposable_domains d
      where lower(split_part(btrim(p_email), '@', 2)) = d.domain
         or lower(split_part(btrim(p_email), '@', 2)) like '%.' || d.domain
    ) then 'disposable'
  end
$$;

-- Whether a player has linked their account (Google, or a confirmed email that is not disposable).
create function identity.account_linked(p_uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select not coalesce(u.is_anonymous, false)
       and (exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
            or (u.email is not null and u.email_confirmed_at is not null and identity.email_problem(u.email) is null))
    from auth.users u where u.id = p_uid), false)
$$;

revoke all on function identity.email_problem(text) from public, anon, authenticated;
revoke all on function identity.account_linked(uuid) from public, anon, authenticated;

-- The app checks an email before asking Auth to send the link (friendly messages, §6.1).
create function public.identity_check_link_email(p_email text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_problem text := identity.email_problem(p_email);
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return case when v_problem is null then jsonb_build_object('ok', true)
              else jsonb_build_object('ok', false, 'problem', v_problem) end;
end;
$$;
revoke all on function public.identity_check_link_email(text) from public, anon;
grant execute on function public.identity_check_link_email(text) to authenticated;
comment on function public.identity_check_link_email(text) is
  'Whether an email can link the account (v1.55 §6.1): {ok: true} or {ok: false, problem: format | disposable}.';
