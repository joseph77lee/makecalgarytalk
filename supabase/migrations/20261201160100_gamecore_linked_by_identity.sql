-- Module: gamecore — "linked account" comes from identity (requirement.md v1.55 §6.1): Google, or
-- an email that is not disposable. Used by the Community Hall rule (§7.6).

create or replace function gamecore.linked(p_uid uuid)
returns boolean
language sql stable set search_path = ''
as $$
  select identity.account_linked(p_uid)
$$;
