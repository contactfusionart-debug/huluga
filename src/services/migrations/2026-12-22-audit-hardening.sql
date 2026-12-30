-- ==============================================================================
-- 2026-12-22: audit hardening
-- ==============================================================================
-- Safe to run more than once. Fixes:
--   1. Vendors SQL functions that existed only in the live database so a fresh
--      setup from the repo migrations has every RPC the app calls.
--   2. Group isolation: no super-admin bypass in group helpers, strict group
--      treasurer/member checks, write-scope triggers that also protect
--      SECURITY DEFINER RPCs from cross-group writes, group-scoped RLS.
--   3. Invite claim reuses an onboarding profile instead of duplicating it and
--      hashes with the pgcrypto digest installed in the `extensions` schema.
--   4. Share requests use the member's group policy (share value + rate).
--   5. set_account_role promotes the account (not another owner's group member)
--      and protects the super admin by auth email.
--   6. Temporary sign-in passwords move to a treasurer-only member_credentials
--      table (profiles.generated_password is always cleared).
--   7. Announcements are scoped to a group.
--   8. get_member_directory only returns active members of the caller's groups.
--   9. Up to 3 groups per treasurer enforced in the database.
--  10. Settings are read through get_app_settings() which only returns the
--      caller's own groups (and all groups for the super admin).
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 0. Schema prerequisites / legacy backfills
-- ------------------------------------------------------------------------------
alter table public.announcements add column if not exists group_id uuid;

update public.announcements
   set group_id = '00000000-0000-0000-0000-000000000001'
 where group_id is null;

update public.fund_entries set group_id = '00000000-0000-0000-0000-000000000001' where group_id is null;
update public.share_requests set group_id = '00000000-0000-0000-0000-000000000001' where group_id is null;
update public.loan_applications set group_id = '00000000-0000-0000-0000-000000000001' where group_id is null;
update public.loans set group_id = '00000000-0000-0000-0000-000000000001' where group_id is null;
update public.loan_payments set group_id = '00000000-0000-0000-0000-000000000001' where group_id is null;

-- Link existing profiles to their auth account / email (profiles.email was null).
update public.profiles p
   set auth_user_id = coalesce(p.auth_user_id, u.id),
       email = coalesce(nullif(lower(p.email), ''), lower(u.email))
  from auth.users u
 where u.id = p.id;

-- ------------------------------------------------------------------------------
-- 1. Member credentials (temporary passwords) - treasurer-only table
-- ------------------------------------------------------------------------------
create table if not exists public.member_credentials (
  profile_id uuid primary key references public.profiles(id) on update cascade on delete cascade,
  username text not null default '',
  password text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.member_credentials enable row level security;
grant select, insert, update, delete on public.member_credentials to authenticated;

insert into public.member_credentials (profile_id, username, password)
select p.id, p.username, p.generated_password
  from public.profiles p
 where p.generated_password is not null
on conflict (profile_id) do update
  set username = excluded.username,
      password = excluded.password,
      updated_at = now();

update public.profiles set generated_password = null where generated_password is not null;

-- Keep older app bundles working: a temporary password written on profiles is
-- moved into member_credentials and removed from the profile row immediately.
create or replace function public.sync_profile_credentials()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.generated_password is not null and pg_trigger_depth() < 2 then
    insert into public.member_credentials (profile_id, username, password)
    values (new.id, new.username, new.generated_password)
    on conflict (profile_id) do update
      set username = excluded.username,
          password = excluded.password,
          updated_at = now();
    update public.profiles set generated_password = null where id = new.id and generated_password is not null;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_sync_profile_credentials on public.profiles;
create trigger trg_sync_profile_credentials
  after insert or update of generated_password on public.profiles
  for each row execute function public.sync_profile_credentials();

-- ------------------------------------------------------------------------------
-- 2. Auth / group helper functions (no super-admin bypass in group helpers)
-- ------------------------------------------------------------------------------
create or replace function public.is_super_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'nftxpecialist@gmail.com';
$$;

create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
     where (p.id = auth.uid() or p.auth_user_id = auth.uid())
       and p.group_id = p_group_id
       and p.status = 'active'
  );
$$;

create or replace function public.is_group_treasurer(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
     where (p.id = auth.uid() or p.auth_user_id = auth.uid())
       and p.group_id = p_group_id
       and p.role = 'treasurer'
       and p.status = 'active'
  ) or exists (
    select 1
      from public.groups g
     where g.id = p_group_id
       and g.owner_auth_user_id = auth.uid()
       and exists (
         select 1 from public.profiles p
          where (p.id = g.owner_auth_user_id or p.auth_user_id = g.owner_auth_user_id)
            and p.role = 'treasurer'
            and p.status = 'active'
       )
  );
$$;

create or replace function public.is_treasurer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
     where (p.id = auth.uid() or p.auth_user_id = auth.uid())
       and p.role = 'treasurer'
       and p.status = 'active'
  );
$$;

create or replace function public.group_policy(p_group_id uuid)
returns table(share_value numeric, monthly_interest_rate numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(
      (select g.share_value from public.groups g where g.id = p_group_id),
      nullif(s.share_value, 0),
      2000.00
    ),
    coalesce(
      (select g.default_monthly_interest_rate from public.groups g where g.id = p_group_id),
      nullif(s.default_monthly_interest_rate, 0),
      10.00
    )
  from (select 1 as k) dummy
  left join public.app_settings s on s.id = 1;
$$;

create or replace function public.group_policy_for_profile(p_profile_id uuid)
returns table(group_id uuid, share_value numeric, monthly_interest_rate numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(p.group_id, '00000000-0000-0000-0000-000000000001'::uuid) as group_id,
    gp.share_value,
    gp.monthly_interest_rate
  from public.profiles p
  cross join lateral public.group_policy(coalesce(p.group_id, '00000000-0000-0000-0000-000000000001'::uuid)) gp
  where p.id = p_profile_id;
$$;

create or replace function public.stamp_group_id_from_member()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_member uuid;
  v_group uuid;
begin
  if (to_jsonb(NEW) ->> 'group_id') is not null then
    return NEW;
  end if;
  v_member := nullif(coalesce(to_jsonb(NEW) ->> 'member_id', to_jsonb(NEW) ->> 'borrower_id'), '')::uuid;
  if v_member is not null then
    select group_id into v_group from public.profiles where id = v_member;
  end if;
  NEW.group_id := coalesce(v_group, '00000000-0000-0000-0000-000000000001'::uuid);
  return NEW;
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. New sign-in: create an UNASSIGNED profile (no group), always a member.
--    Group membership is granted only through an invite (claim_group_invite) or
--    by the treasurer enrolling the member in their group.
-- ------------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
  v_full_name text;
  v_enrolled public.profiles;
  v_cred public.member_credentials;
begin
  v_username := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    nullif(split_part(new.email, '@', 1), ''),
    'user_' || substr(new.id::text, 1, 8)
  );

  -- A profile the treasurer enrolled that has no login yet.
  select p.* into v_enrolled
    from public.profiles p
   where lower(p.username) = lower(v_username)
     and p.auth_user_id is null
     and not exists (select 1 from auth.users u where u.id = p.id)
   limit 1
   for update of p;

  if found then
    select c.* into v_cred from public.member_credentials c where c.profile_id = v_enrolled.id limit 1;
    -- Only the person holding the password the treasurer gave out may take it over.
    if v_cred.profile_id is not null
      and coalesce(new.encrypted_password, '') <> ''
      and new.encrypted_password = extensions.crypt(v_cred.password, new.encrypted_password)
    then
      -- Keep the profile id (member records reference it); link the login to it.
      update public.profiles
         set auth_user_id = new.id,
             email = lower(new.email),
             generated_password = null,
             status = 'active'
       where id = v_enrolled.id;
      delete from public.member_credentials where profile_id = v_enrolled.id;
      return new;
    end if;

    -- The registration form always sends a username: stop it, so a stranger can
    -- neither open the member's records nor block the member's own first sign-in.
    if coalesce(trim(new.raw_user_meta_data ->> 'username'), '') <> '' then
      raise exception 'This username is reserved for an enrolled member.';
    end if;
  end if;

  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    v_username
  );

  if exists (select 1 from public.profiles where lower(username) = lower(v_username)) then
    v_username := v_username || '_' || substr(new.id::text, 1, 8);
  end if;

  -- Always a plain member with no group. Treasurer access is granted only by
  -- the super admin (set_account_role).
  insert into public.profiles (
    id, auth_user_id, email, username, full_name, role, avatar_url, phone_number, joined_date, status
  ) values (
    new.id,
    new.id,
    nullif(lower(new.email), ''),
    v_username,
    v_full_name,
    'member',
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'phone_number',
    (now() at time zone 'Asia/Manila')::date,
    'active'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.ensure_my_profile()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_meta jsonb;
  v_username text;
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'Sign in first.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if found then
    -- Keep auth link/email filled for older rows (super admin row had both null).
    if v_profile.auth_user_id is null or coalesce(v_profile.email, '') = '' then
      update public.profiles
         set auth_user_id = coalesce(auth_user_id, v_uid),
             email = coalesce(nullif(lower(email), ''), nullif(lower(auth.jwt() ->> 'email'), ''))
       where id = v_profile.id
       returning * into v_profile;
    end if;
    return v_profile;
  end if;

  -- Existing profile linked to this login (multi-group membership / enrolled member).
  select * into v_profile
    from public.profiles
   where auth_user_id = v_uid
   order by (group_id is null) asc, created_at asc nulls last
   limit 1;
  if found then
    return v_profile;
  end if;

  select email, coalesce(raw_user_meta_data, '{}'::jsonb)
    into v_email, v_meta
    from auth.users where id = v_uid;
  if not found then
    raise exception 'This login no longer exists. Please sign in again.';
  end if;

  v_username := coalesce(
    nullif(trim(v_meta ->> 'username'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'user_' || substr(v_uid::text, 1, 8)
  );
  -- Never take over another member's profile because the names happen to match.
  if exists (select 1 from public.profiles where lower(username) = lower(v_username)) then
    v_username := v_username || '_' || substr(v_uid::text, 1, 8);
  end if;

  -- Always a plain member with no group: this function must never hand out
  -- treasurer access or enroll the account into a group.
  insert into public.profiles (id, auth_user_id, email, username, full_name, role, avatar_url, joined_date, status)
  values (
    v_uid,
    v_uid,
    nullif(lower(v_email), ''),
    v_username,
    coalesce(
      nullif(trim(v_meta ->> 'full_name'), ''),
      nullif(trim(v_meta ->> 'name'), ''),
      v_username
    ),
    'member',
    v_meta ->> 'avatar_url',
    (now() at time zone 'Asia/Manila')::date,
    'active'
  )
  on conflict (id) do nothing;

  select * into v_profile from public.profiles where id = v_uid;
  return v_profile;
end;
$$;

-- ------------------------------------------------------------------------------
-- 4. Invite claim: reuse an onboarding profile instead of duplicating it
-- ------------------------------------------------------------------------------
create or replace function public.claim_group_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_hash text;
  v_inv public.group_invites%rowtype;
  v_profile public.profiles%rowtype;
  v_name text;
  v_username text;
begin
  if v_uid is null then
    raise exception 'Sign in required';
  end if;
  if p_token is null or length(trim(p_token)) < 10 then
    raise exception 'Invalid invite link';
  end if;
  -- pgcrypto lives in the `extensions` schema on Supabase.
  v_hash := encode(extensions.digest(trim(p_token), 'sha256'), 'hex');

  select * into v_inv from public.group_invites where token_hash = v_hash for update;
  if not found then raise exception 'Invite not found'; end if;
  if v_inv.status = 'accepted' then
    if v_inv.accepted_auth_user_id = v_uid and v_inv.accepted_profile_id is not null then
      return jsonb_build_object('ok', true, 'group_id', v_inv.group_id, 'profile_id', v_inv.accepted_profile_id, 'already_accepted', true);
    end if;
    raise exception 'Invite already used';
  end if;
  if v_inv.status = 'revoked' then raise exception 'Invite was revoked'; end if;
  if v_inv.status = 'expired' or v_inv.expires_at < now() then
    update public.group_invites set status = 'expired' where id = v_inv.id and status = 'pending';
    raise exception 'Invite expired';
  end if;
  if v_inv.invited_email is not null and length(trim(v_inv.invited_email)) > 0 and lower(trim(v_inv.invited_email)) <> v_email then
    raise exception 'This invite is for a different email address';
  end if;

  -- 1) Already a member of the invited group (linked by auth_user_id or id)?
  select * into v_profile
    from public.profiles
   where group_id = v_inv.group_id
     and (auth_user_id = v_uid or id = v_uid)
   limit 1;

  if not found then
    -- 2) Reuse the member's onboarding profile (signed in but not in any group yet).
    --    Account-level treasurer profiles are left alone so treasurer status is kept.
    select * into v_profile
      from public.profiles
     where (auth_user_id = v_uid or id = v_uid)
       and group_id is null
       and role = 'member'
     order by created_at asc nulls last
     limit 1
     for update;

    if found then
      update public.profiles
         set group_id = v_inv.group_id,
             auth_user_id = coalesce(auth_user_id, v_uid),
             email = coalesce(nullif(v_email, ''), email),
             status = 'active',
             role = v_inv.role,
             full_name = coalesce(nullif(trim(v_inv.full_name), ''), full_name),
             phone_number = coalesce(phone_number, v_inv.phone_number),
             committed_shares = coalesce(committed_shares, 0) + coalesce(v_inv.committed_shares, 0),
             committed_capital = coalesce(committed_capital, 0) + coalesce(v_inv.committed_capital, 0)
       where id = v_profile.id
       returning * into v_profile;
    else
      -- 3) New membership profile (e.g. already in another group, or treasurer account).
      v_name := coalesce(nullif(trim(v_inv.full_name), ''), split_part(v_email, '@', 1), 'Member');
      v_username := lower(regexp_replace(split_part(coalesce(nullif(v_email, ''), v_name), '@', 1), '[^a-z0-9_]+', '_', 'g'));
      if length(v_username) < 3 then v_username := 'member_' || substr(v_uid::text, 1, 8); end if;
      while exists (select 1 from public.profiles where lower(username) = lower(v_username)) loop
        v_username := v_username || '_' || substr(v_uid::text, 1, 4);
      end loop;
      insert into public.profiles (
        group_id, auth_user_id, email, username, full_name, role, status, joined_date, phone_number, committed_shares, committed_capital
      ) values (
        v_inv.group_id, v_uid, nullif(v_email, ''), v_username, v_name, v_inv.role, 'active',
        (now() at time zone 'Asia/Manila')::date,
        v_inv.phone_number, coalesce(v_inv.committed_shares, 0), coalesce(v_inv.committed_capital, 0)
      ) returning * into v_profile;
    end if;
  else
    update public.profiles
       set email = coalesce(email, nullif(v_email, '')),
           auth_user_id = coalesce(auth_user_id, v_uid),
           status = 'active',
           role = case when v_profile.role = 'treasurer' then 'treasurer' else v_inv.role end
     where id = v_profile.id
     returning * into v_profile;
  end if;

  update public.group_invites
     set status = 'accepted', accepted_at = now(), accepted_auth_user_id = v_uid, accepted_profile_id = v_profile.id
   where id = v_inv.id;

  return jsonb_build_object('ok', true, 'group_id', v_inv.group_id, 'profile_id', v_profile.id, 'role', v_profile.role);
end;
$$;

-- ------------------------------------------------------------------------------
-- 5. Super admin role switch
-- ------------------------------------------------------------------------------
create or replace function public.set_account_role(p_profile_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_auth uuid;
  v_super uuid;
  v_count integer := 0;
  v_username text;
  v_email text;
begin
  if not public.is_super_admin() then
    raise exception 'Super admin only';
  end if;
  if v_role not in ('member', 'treasurer') then
    raise exception 'Invalid role';
  end if;
  select * into v_profile from public.profiles where id = p_profile_id;
  if not found then raise exception 'Account not found'; end if;

  -- Identify the auth account (profiles.email can be null for older rows).
  v_auth := v_profile.auth_user_id;
  if v_auth is null and coalesce(v_profile.email, '') <> '' then
    select u.id into v_auth from auth.users u where lower(u.email) = lower(v_profile.email) limit 1;
  end if;
  if v_auth is null and exists (select 1 from auth.users u where u.id = p_profile_id) then
    v_auth := p_profile_id;
  end if;
  if v_auth is null and exists (select 1 from public.profiles p where p.id = p_profile_id and p.auth_user_id is not null) then
    v_auth := (select p.auth_user_id from public.profiles p where p.id = p_profile_id);
  end if;

  select u.id into v_super from auth.users u where lower(u.email) = 'nftxpecialist@gmail.com' limit 1;
  if v_super is not null and (v_auth = v_super or p_profile_id = v_super) then
    raise exception 'Cannot change the super admin role';
  end if;
  if lower(coalesce(v_profile.email, '')) = 'nftxpecialist@gmail.com' then
    raise exception 'Cannot change the super admin role';
  end if;
  if v_auth is null then
    raise exception 'This account has not signed in yet. Ask them to sign in with Google first.';
  end if;

  if v_role = 'treasurer' then
    -- Promote the account-level (unassigned) profile, not a membership profile
    -- inside another treasurer's group. Create one when the account is only a
    -- member of some group.
    update public.profiles
       set role = 'treasurer', status = 'active', auth_user_id = v_auth
     where (auth_user_id = v_auth or id = v_auth) and group_id is null;
    get diagnostics v_count = row_count;

    if v_count = 0 then
      if not exists (
        select 1 from public.profiles
         where (auth_user_id = v_auth or id = v_auth) and role = 'treasurer' and group_id is null
      ) then
        select * into v_profile
          from public.profiles
         where auth_user_id = v_auth or id = v_auth
         order by created_at asc nulls last
         limit 1;
        select lower(email) into v_email from auth.users where id = v_auth;
        v_username := left(coalesce(nullif(v_profile.username, ''), split_part(coalesce(v_email, 'treasurer'), '@', 1), 'treasurer'), 24)
                      || '_t_' || substr(v_auth::text, 1, 4);
        while exists (select 1 from public.profiles where lower(username) = lower(v_username)) loop
          v_username := v_username || substr(md5(random()::text), 1, 3);
        end loop;
        insert into public.profiles (
          auth_user_id, email, username, full_name, role, status, joined_date, avatar_url, phone_number
        ) values (
          v_auth,
          coalesce(nullif(lower(v_profile.email), ''), v_email),
          v_username,
          v_profile.full_name,
          'treasurer',
          'active',
          (now() at time zone 'Asia/Manila')::date,
          v_profile.avatar_url,
          v_profile.phone_number
        ) returning * into v_profile;
      end if;
    end if;
  else
    select count(*) into v_count from public.groups where owner_auth_user_id = v_auth;
    if v_count > 0 then
      raise exception 'This treasurer still owns % group(s). A group must always have one treasurer, so demotion is blocked until those groups are removed.', v_count;
    end if;
    update public.profiles set role = 'member' where auth_user_id = v_auth or id = v_auth;
  end if;

  return jsonb_build_object('ok', true, 'profile_id', p_profile_id, 'role', v_role, 'auth_user_id', v_auth);
end;
$$;

create or replace function public.promote_to_treasurer(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_profile_id uuid;
begin
  if not public.is_super_admin() then raise exception 'Super admin only'; end if;
  if v_email = '' then raise exception 'Email required'; end if;
  if v_email = 'nftxpecialist@gmail.com' then raise exception 'Cannot change the super admin role'; end if;
  select p.id into v_profile_id
    from public.profiles p
   where lower(p.email) = v_email
      or p.auth_user_id = (select u.id from auth.users u where lower(u.email) = v_email limit 1)
   order by p.created_at asc nulls last
   limit 1;
  if v_profile_id is null then
    raise exception 'Account not found. Ask the treasurer to sign in with Google first.';
  end if;
  return public.set_account_role(v_profile_id, 'treasurer');
end;
$$;

create or replace function public.demote_to_member(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_profile_id uuid;
begin
  if not public.is_super_admin() then raise exception 'Super admin only'; end if;
  if v_email = '' then raise exception 'Email required'; end if;
  if v_email = 'nftxpecialist@gmail.com' then raise exception 'Cannot change the super admin role'; end if;
  select p.id into v_profile_id
    from public.profiles p
   where lower(p.email) = v_email
      or p.auth_user_id = (select u.id from auth.users u where lower(u.email) = v_email limit 1)
   order by p.created_at asc nulls last
   limit 1;
  if v_profile_id is null then raise exception 'Account not found'; end if;
  return public.set_account_role(v_profile_id, 'member');
end;
$$;

-- ------------------------------------------------------------------------------
-- 6. Temporary-password sign-in / change password use member_credentials
-- ------------------------------------------------------------------------------
create or replace function public.member_login(p_username text, p_password text)
returns setof public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles%rowtype;
begin
  select p.* into rec
    from public.profiles p
    join public.member_credentials c on c.profile_id = p.id
   where lower(p.username) = lower(trim(p_username))
     and c.password is not null
     and c.password = p_password
     and p.status = 'active'
   order by p.created_at asc nulls last
   limit 1;

  if found then
    rec.generated_password := null;
    return next rec;
  end if;
end;
$$;

create or replace function public.member_change_password(p_profile_id uuid, p_new_password text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;
  if length(coalesce(p_new_password, '')) < 6 then
    raise exception 'Password must be at least 6 characters.';
  end if;
  if not exists (
    select 1 from public.profiles p
     where p.id = p_profile_id
       and (p.id = auth.uid() or p.auth_user_id = auth.uid() or (p.group_id is not null and public.is_group_treasurer(p.group_id)))
  ) then
    raise exception 'Unauthorized password update';
  end if;

  insert into public.member_credentials (profile_id, username, password, updated_at)
  select p.id, p.username, p_new_password, now() from public.profiles p where p.id = p_profile_id
  on conflict (profile_id) do update
    set username = excluded.username,
        password = excluded.password,
        updated_at = now();
end;
$$;

-- ------------------------------------------------------------------------------
-- 7. Share requests: group policy + linked-profile ownership
-- ------------------------------------------------------------------------------
create or replace function public.member_request_shares(
  p_shares numeric,
  p_notes text default null,
  p_reference_no text default null,
  p_request_type text default 'paid'
)
returns public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_manila_date date := (now() at time zone 'Asia/Manila')::date;
  v_share_value numeric;
  v_interest_rate numeric;
  v_shares numeric;
  v_capital numeric;
  v_req_type text;
  v_adv_rate numeric := 0;
  v_adv_interest numeric := 0;
  v_amount numeric;
  v_req public.share_requests;
begin
  if v_uid is null then
    raise exception 'Authentication required to request shares.';
  end if;

  select * into v_profile
    from public.profiles
   where id = v_uid or auth_user_id = v_uid
   order by (id = v_uid) desc, created_at asc nulls last
   limit 1;
  if not found then
    raise exception 'Member profile not found.';
  end if;
  if v_profile.status <> 'active' then
    raise exception 'Only active members can request shares.';
  end if;
  if v_profile.group_id is null then
    raise exception 'Join a group before requesting shares.';
  end if;

  if not (
    extract(month from v_manila_date) = 12
    and extract(day from v_manila_date) between 15 and 31
  ) then
    raise exception 'Members can only request shares during the annual enrollment window (December 15 to December 31).';
  end if;

  v_req_type := lower(coalesce(nullif(trim(p_request_type), ''), 'paid'));
  if v_req_type not in ('paid', 'committed') then
    raise exception 'Invalid share request type. Expected paid or committed.';
  end if;

  v_shares := round(coalesce(p_shares, 0)::numeric, 2);
  if v_shares <= 0 or v_shares > 500 then
    raise exception 'Shares count must be greater than 0 and at most 500.';
  end if;

  -- Use the member's own group policy (not the shared global app_settings row).
  select gp.share_value, gp.monthly_interest_rate
    into v_share_value, v_interest_rate
    from public.group_policy_for_profile(v_profile.id) gp;

  if v_share_value is null or v_share_value <= 0 then v_share_value := 2000; end if;
  if v_interest_rate is null or v_interest_rate <= 0 then v_interest_rate := 10.0; end if;
  v_share_value := round(v_share_value, 2);
  v_interest_rate := round(v_interest_rate, 2);

  v_capital := round((v_shares * v_share_value)::numeric, 2);

  if v_req_type = 'committed' then
    v_adv_rate := v_interest_rate;
    v_adv_interest := round((v_capital * (v_adv_rate / 100.0))::numeric, 2);
    v_amount := v_adv_interest;
  else
    v_adv_rate := 0;
    v_adv_interest := 0;
    v_amount := v_capital;
  end if;

  insert into public.share_requests (
    member_id, member_name, shares_count, per_share_value, amount, request_type,
    advance_interest_rate, advance_interest_amount, status, reference_no, notes, requested_date, group_id
  ) values (
    v_profile.id, v_profile.full_name, v_shares, v_share_value, v_amount, v_req_type,
    v_adv_rate, v_adv_interest, 'pending', nullif(trim(p_reference_no), ''), nullif(trim(p_notes), ''),
    v_manila_date, v_profile.group_id
  )
  returning * into v_req;

  return v_req;
end;
$$;

create or replace function public.member_cancel_share_request(p_request_id uuid)
returns public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.share_requests;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_req from public.share_requests where id = p_request_id for update;
  if not found then raise exception 'Share request not found.'; end if;

  if not (
    exists (
      select 1 from public.profiles p
       where p.id = v_req.member_id and (p.id = v_uid or p.auth_user_id = v_uid)
    )
    or public.is_group_treasurer(v_req.group_id)
  ) then
    raise exception 'Not authorized to cancel this share request.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Only pending share requests can be cancelled.';
  end if;

  update public.share_requests
     set status = 'cancelled',
         reviewed_by = v_uid,
         reviewed_at = now(),
         review_notes = 'Cancelled by member'
   where id = p_request_id
   returning * into v_req;

  return v_req;
end;
$$;

create or replace function public.treasurer_create_committed_share_request(
  p_member_id uuid,
  p_shares numeric,
  p_paid_now boolean default false,
  p_reference_no text default null,
  p_notes text default null,
  p_date date default null
)
returns public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_pay_date date := public.share_payment_date(p_date);
  v_share_value numeric;
  v_interest_rate numeric;
  v_shares numeric;
  v_capital numeric;
  v_adv_interest numeric;
  v_shares_label text;
  v_entry_id uuid;
  v_req public.share_requests;
begin
  if v_uid is null then
    raise exception 'Treasurer privileges required to add committed shares for a member.';
  end if;

  select * into v_profile from public.profiles where id = p_member_id for update;
  if not found then
    raise exception 'Member profile not found.';
  end if;

  if v_profile.group_id is null or not public.is_group_treasurer(v_profile.group_id) then
    raise exception 'Only the treasurer of this member''s group can add committed shares.';
  end if;

  v_shares := round(coalesce(p_shares, 0)::numeric, 2);
  if v_shares <= 0 or v_shares > 500 then
    raise exception 'Shares count must be greater than 0 and at most 500.';
  end if;

  -- Use the member's own group policy (not the shared global app_settings row).
  select gp.share_value, gp.monthly_interest_rate
    into v_share_value, v_interest_rate
    from public.group_policy_for_profile(v_profile.id) gp;

  if v_share_value is null or v_share_value <= 0 then v_share_value := 2000; end if;
  if v_interest_rate is null or v_interest_rate <= 0 then v_interest_rate := 10.0; end if;
  v_share_value := round(v_share_value, 2);
  v_interest_rate := round(v_interest_rate, 2);

  v_capital := round((v_shares * v_share_value)::numeric, 2);
  v_adv_interest := round((v_capital * (v_interest_rate / 100.0))::numeric, 2);
  v_shares_label := format(
    '%s %s',
    trim_scale(v_shares)::text,
    case when v_shares = 1 then 'share' else 'shares' end
  );

  if coalesce(p_paid_now, false) then
    update public.profiles
       set committed_shares = coalesce(committed_shares, 0) + v_shares,
           committed_capital = coalesce(committed_capital, 0) + v_capital
     where id = p_member_id;

    insert into public.fund_entries (
      type, category, amount, shares_count, direction, member_id, member_name, recorded_by, description, date, reference_no, group_id
    ) values (
      'deposit', 'share_interest_advance', v_adv_interest, v_shares, 'inflow', v_profile.id, v_profile.full_name, v_uid,
      format('Advance interest for committed shares (%s @ %s%%)', v_shares_label, trim_scale(v_interest_rate)::text)
        || coalesce(' - ' || nullif(trim(p_notes), ''), ''),
      v_pay_date, nullif(trim(p_reference_no), ''), v_profile.group_id
    )
    returning id into v_entry_id;

    insert into public.share_requests (
      member_id, member_name, shares_count, per_share_value, amount, request_type,
      advance_interest_rate, advance_interest_amount, status, reference_no, notes, requested_date,
      reviewed_by, reviewed_at, review_notes, fund_entry_id, group_id
    ) values (
      v_profile.id, v_profile.full_name, v_shares, v_share_value, v_adv_interest, 'committed',
      v_interest_rate, v_adv_interest, 'approved', nullif(trim(p_reference_no), ''), nullif(trim(p_notes), ''),
      v_pay_date, v_uid, now(), 'Advance interest paid upfront', v_entry_id, v_profile.group_id
    )
    returning * into v_req;
  else
    insert into public.share_requests (
      member_id, member_name, shares_count, per_share_value, amount, request_type,
      advance_interest_rate, advance_interest_amount, status, reference_no, notes, requested_date, group_id
    ) values (
      v_profile.id, v_profile.full_name, v_shares, v_share_value, v_adv_interest, 'committed',
      v_interest_rate, v_adv_interest, 'pending', nullif(trim(p_reference_no), ''),
      coalesce(nullif(trim(p_notes), ''), 'Pending advance interest payment (to be paid later)'),
      v_pay_date, v_profile.group_id
    )
    returning * into v_req;
  end if;

  return v_req;
end;
$$;

-- ------------------------------------------------------------------------------
-- 8. Loan application RPCs + guard (group-scoped, linked profiles supported)
-- ------------------------------------------------------------------------------
create or replace function public.cancel_loan_application(p_application_id uuid, p_notes text default 'Cancelled by applicant')
returns setof public.loan_applications
language sql
security definer
set search_path = public
as $$
  update public.loan_applications
     set status = 'cancelled',
         review_notes = coalesce(p_notes, 'Cancelled by applicant'),
         reviewed_at = timezone('utc'::text, now())
   where id = p_application_id
     and status = 'pending'
     and (
       borrower_id = auth.uid()
       or exists (select 1 from public.profiles p where p.id = loan_applications.borrower_id and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
       or public.is_group_treasurer(group_id)
     )
  returning *;
$$;

create or replace function public.respond_co_maker_request(p_application_id uuid, p_co_maker_status text, p_notes text default null)
returns setof public.loan_applications
language sql
security definer
set search_path = public
as $$
  update public.loan_applications
     set co_maker_status = p_co_maker_status,
         co_maker_responded_at = timezone('utc'::text, now()),
         co_maker_notes = coalesce(p_notes, co_maker_notes)
   where id = p_application_id
     and status = 'pending'
     and p_co_maker_status in ('accepted', 'declined')
     and (
       co_maker_id = auth.uid()
       or exists (select 1 from public.profiles p where p.id = loan_applications.co_maker_id and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
       or public.is_group_treasurer(group_id)
     )
  returning *;
$$;

create or replace function public.guard_loan_application_updates()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;
  if public.is_group_treasurer(coalesce(new.group_id, old.group_id)) then
    return new;
  end if;

  if new.borrower_id is distinct from old.borrower_id
     or new.borrower_name is distinct from old.borrower_name
     or new.requested_amount is distinct from old.requested_amount
     or new.purpose is distinct from old.purpose
     or new.monthly_interest_rate is distinct from old.monthly_interest_rate
     or new.applied_date is distinct from old.applied_date
     or new.co_maker_required is distinct from old.co_maker_required
     or new.co_maker_id is distinct from old.co_maker_id
     or new.co_maker_name is distinct from old.co_maker_name
     or new.group_id is distinct from old.group_id
  then
    raise exception 'Only the treasurer of this group may modify core loan application terms.';
  end if;

  if new.status is distinct from old.status then
    if not (
      new.status = 'cancelled' and old.status = 'pending'
      and exists (
        select 1 from public.profiles p
         where p.id = old.borrower_id and (p.id = v_uid or p.auth_user_id = v_uid)
      )
    ) then
      raise exception 'Only the treasurer of this group may change this loan application status.';
    end if;
  end if;

  if new.co_maker_status is distinct from old.co_maker_status then
    if not (
      new.co_maker_status in ('accepted', 'declined') and old.status = 'pending'
      and exists (
        select 1 from public.profiles p
         where p.id = old.co_maker_id and (p.id = v_uid or p.auth_user_id = v_uid)
      )
    ) then
      raise exception 'Only the nominated co-maker may respond to this request.';
    end if;
  end if;

  if (new.review_notes is distinct from old.review_notes
      or new.reviewed_at is distinct from old.reviewed_at
      or new.reviewed_by is distinct from old.reviewed_by)
     and not (new.status = 'cancelled' and old.status = 'pending' and new.co_maker_status is not distinct from old.co_maker_status)
  then
    raise exception 'Only the treasurer of this group may review this loan application.';
  end if;

  return new;
end;
$$;

-- Treasurer-side correction RPCs: scope every action to the record's own group.
create or replace function public.assert_treasurer_reason(p_reason text, p_min integer)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not public.is_treasurer() then
    raise exception 'Only the treasurer can make this correction.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < p_min then
    raise exception 'A reason of at least % characters is required.', p_min;
  end if;
  select coalesce(nullif(btrim(full_name), ''), username) into v_name
    from public.profiles
   where (id = auth.uid() or auth_user_id = auth.uid())
     and role = 'treasurer'
     and status = 'active'
   order by created_at asc nulls last
   limit 1;
  return coalesce(v_name, 'Treasurer');
end;
$$;

create or replace function public.treasurer_review_share_request(
  p_request_id uuid,
  p_action text,
  p_review_notes text default null,
  p_date date default null
)
returns public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.share_requests;
  v_pay_date date := public.share_payment_date(p_date);
  v_entry_id uuid;
  v_desc text;
  v_committed_cap numeric;
  v_shares_label text;
begin
  if v_uid is null then
    raise exception 'Treasurer privileges required to review share requests.';
  end if;

  if p_action not in ('approved', 'rejected') then
    raise exception 'Invalid review action. Expected approved or rejected.';
  end if;

  select * into v_req from public.share_requests where id = p_request_id for update;
  if not found then
    raise exception 'Share request not found.';
  end if;
  if v_req.group_id is null or not public.is_group_treasurer(v_req.group_id) then
    raise exception 'Only the treasurer of this group can review its share requests.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'This share request has already been processed (status: %).', v_req.status;
  end if;

  if p_action = 'approved' then
    v_shares_label := format(
      '%s %s',
      trim_scale(v_req.shares_count)::text,
      case when v_req.shares_count = 1 then 'share' else 'shares' end
    );

    if v_req.request_type = 'committed' then
      v_committed_cap := round((v_req.shares_count * v_req.per_share_value)::numeric, 2);

      update public.profiles
         set committed_shares = coalesce(committed_shares, 0) + v_req.shares_count,
             committed_capital = coalesce(committed_capital, 0) + v_committed_cap
       where id = v_req.member_id;

      v_desc := format(
        'Advance interest for committed shares (%s @ %s%%)',
        v_shares_label,
        trim_scale(v_req.advance_interest_rate)::text
      ) || coalesce(
        ' - ' || nullif(
          nullif(trim(v_req.notes), ''),
          'Pending advance interest payment (to be paid later)'
        ),
        ''
      );

      insert into public.fund_entries (
        type, category, amount, shares_count, direction, member_id, member_name, recorded_by, description, date, reference_no, group_id
      ) values (
        'deposit', 'share_interest_advance',
        coalesce(nullif(v_req.advance_interest_amount, 0), v_req.amount),
        v_req.shares_count, 'inflow', v_req.member_id, v_req.member_name, v_uid, v_desc, v_pay_date, v_req.reference_no, v_req.group_id
      )
      returning id into v_entry_id;
    else
      v_desc := coalesce(
        nullif(trim(v_req.notes), ''),
        format('Verified share contribution (%s @ %s/share)', v_shares_label, v_req.per_share_value)
      );

      insert into public.fund_entries (
        type, amount, shares_count, direction, member_id, member_name, recorded_by, description, date, reference_no, group_id
      ) values (
        'contribution', v_req.amount, v_req.shares_count, 'inflow', v_req.member_id, v_req.member_name, v_uid, v_desc, v_pay_date, v_req.reference_no, v_req.group_id
      )
      returning id into v_entry_id;
    end if;

    update public.share_requests
       set status = 'approved',
           reviewed_by = v_uid,
           reviewed_at = now(),
           review_notes = nullif(trim(p_review_notes), ''),
           fund_entry_id = v_entry_id
     where id = p_request_id
     returning * into v_req;
  else
    update public.share_requests
       set status = 'rejected',
           reviewed_by = v_uid,
           reviewed_at = now(),
           review_notes = nullif(trim(p_review_notes), '')
     where id = p_request_id
     returning * into v_req;
  end if;

  return v_req;
end;
$$;

create or replace function public.treasurer_settle_committed_shares(
  p_member_id uuid,
  p_shares_to_settle numeric default null,
  p_reference_no text default null,
  p_notes text default null,
  p_date date default null
)
returns public.fund_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_pay_date date := public.share_payment_date(p_date);
  v_first_commitment date;
  v_current_shares numeric;
  v_current_capital numeric;
  v_settle_shares numeric;
  v_settle_capital numeric;
  v_remaining_shares numeric;
  v_remaining_capital numeric;
  v_shares_label text;
  v_desc text;
  v_entry public.fund_entries;
begin
  if v_uid is null then
    raise exception 'Treasurer privileges required to settle committed shares.';
  end if;

  select * into v_profile from public.profiles where id = p_member_id for update;
  if not found then
    raise exception 'Member profile not found.';
  end if;
  if v_profile.group_id is null or not public.is_group_treasurer(v_profile.group_id) then
    raise exception 'Only the treasurer of this member''s group can settle committed shares.';
  end if;

  v_current_shares := round(coalesce(v_profile.committed_shares, 0)::numeric, 2);
  v_current_capital := round(coalesce(v_profile.committed_capital, 0)::numeric, 2);

  if v_current_shares <= 0 or v_current_capital <= 0 then
    raise exception 'This member has no unpaid committed shares to settle.';
  end if;

  v_settle_shares := round(coalesce(p_shares_to_settle, v_current_shares)::numeric, 2);
  if v_settle_shares <= 0 or v_settle_shares > v_current_shares then
    raise exception 'Shares to settle must be greater than 0 and at most %.', v_current_shares;
  end if;

  -- Capital cannot be paid before it was committed: monthly interest would ignore it.
  select min(f.date) into v_first_commitment
    from public.fund_entries f
   where f.member_id = p_member_id
     and f.type = 'deposit'
     and f.direction = 'inflow'
     and not f.voided
     and (
       f.category = 'share_interest_advance'
       or (f.category is null and f.description ilike '%advance interest%')
     );
  if v_pay_date < coalesce(v_first_commitment, v_profile.joined_date) then
    raise exception 'The payment cannot be earlier than the day the shares were committed.';
  end if;

  if v_settle_shares >= v_current_shares then
    v_settle_shares := v_current_shares;
    v_settle_capital := v_current_capital;
    v_remaining_shares := 0;
    v_remaining_capital := 0;
  else
    v_settle_capital := round((v_current_capital * (v_settle_shares / v_current_shares))::numeric, 2);
    v_remaining_shares := greatest(0, round((v_current_shares - v_settle_shares)::numeric, 2));
    v_remaining_capital := greatest(0, round((v_current_capital - v_settle_capital)::numeric, 2));
  end if;

  update public.profiles
     set committed_shares = v_remaining_shares,
         committed_capital = v_remaining_capital
   where id = p_member_id;

  v_shares_label := format(
    '%s %s',
    trim_scale(v_settle_shares)::text,
    case when v_settle_shares = 1 then 'share' else 'shares' end
  );

  v_desc := format('Committed share capital settled (%s converted to paid-up capital)', v_shares_label)
    || coalesce(' - ' || nullif(trim(p_notes), ''), '');

  insert into public.fund_entries (
    type, category, amount, shares_count, direction, member_id, member_name, recorded_by, description, date, reference_no, group_id
  ) values (
    'contribution', 'share_settlement', v_settle_capital, v_settle_shares, 'inflow', v_profile.id, v_profile.full_name,
    v_uid, v_desc, v_pay_date, nullif(trim(p_reference_no), ''), v_profile.group_id
  )
  returning * into v_entry;

  return v_entry;
end;
$$;

create or replace function public.treasurer_edit_share_request(p_request_id uuid, p_reference_no text, p_notes text, p_reason text)
returns setof public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 5);
  v_request public.share_requests;
begin
  select * into v_request from public.share_requests where id = p_request_id for update;
  if not found then raise exception 'Share request not found.'; end if;
  if v_request.group_id is null or not public.is_group_treasurer(v_request.group_id) then
    raise exception 'Only the treasurer of this group can edit share requests.';
  end if;
  if v_request.voided then raise exception 'Voided share requests cannot be edited.'; end if;

  return query
  update public.share_requests
     set reference_no = nullif(btrim(coalesce(p_reference_no, '')), ''),
         notes = nullif(btrim(coalesce(p_notes, '')), ''),
         edited_at = now(), edited_by = v_by, edit_reason = btrim(p_reason)
   where id = p_request_id
   returning *;
end;
$$;

create or replace function public.treasurer_void_share_request(p_request_id uuid, p_reason text)
returns setof public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 10);
  v_request public.share_requests;
  v_committed numeric;
begin
  select * into v_request from public.share_requests where id = p_request_id for update;
  if not found then raise exception 'Share request not found.'; end if;
  if v_request.group_id is null or not public.is_group_treasurer(v_request.group_id) then
    raise exception 'Only the treasurer of this group can void share requests.';
  end if;
  if v_request.voided then raise exception 'This share request is already voided.'; end if;
  if v_request.status not in ('pending', 'approved') then
    raise exception 'A % share request has nothing to void.', v_request.status;
  end if;

  if v_request.status = 'approved' then
    if v_request.fund_entry_id is null then
      raise exception 'This approved request has no linked ledger row, so it cannot be voided safely.';
    end if;

    if v_request.request_type = 'committed' then
      select coalesce(committed_shares, 0) into v_committed
        from public.profiles where id = v_request.member_id for update;
      if coalesce(v_committed, 0) < v_request.shares_count then
        raise exception 'Some of these committed shares were already settled, so this request can no longer be voided.';
      end if;
      update public.profiles
         set committed_shares = committed_shares - v_request.shares_count,
             committed_capital = greatest(
               0, committed_capital - round(v_request.shares_count * v_request.per_share_value, 2))
       where id = v_request.member_id;
    end if;

    perform public.void_linked_fund_entry(
      v_request.fund_entry_id,
      null,
      case when v_request.request_type = 'committed'
        then coalesce(nullif(v_request.advance_interest_amount, 0), v_request.amount)
        else v_request.amount end,
      v_request.member_id,
      'Share request voided: ' || btrim(p_reason), v_by);
  end if;

  return query
  update public.share_requests
     set voided = true, voided_at = now(), voided_by = v_by, void_reason = btrim(p_reason),
         status = case when status = 'pending' then 'cancelled' else status end
   where id = p_request_id
   returning *;
end;
$$;

create or replace function public.treasurer_void_loan(p_loan_id uuid, p_reason text, p_fund_entry_id uuid default null)
returns setof public.loans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 10);
  v_loan public.loans;
begin
  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then raise exception 'Loan not found.'; end if;
  if v_loan.group_id is null or not public.is_group_treasurer(v_loan.group_id) then
    raise exception 'Only the treasurer of this group can void its loans.';
  end if;
  if v_loan.voided then raise exception 'This loan is already voided.'; end if;
  if v_loan.principal_paid > 0 or v_loan.interest_paid > 0 or exists (
    select 1 from public.loan_payments p where p.loan_id = p_loan_id and not p.voided
  ) then
    raise exception 'This loan has recorded repayments. Void the payments first.';
  end if;

  if p_fund_entry_id is not null then
    perform public.void_linked_fund_entry(
      p_fund_entry_id, 'loan_disbursement', v_loan.principal_amount, v_loan.borrower_id,
      'Loan voided: ' || btrim(p_reason), v_by);
  end if;

  update public.loan_applications
     set status = 'cancelled',
         review_notes = 'Loan voided: ' || btrim(p_reason),
         reviewed_at = now()
   where id = v_loan.application_id and status = 'disbursed';

  return query
  update public.loans
     set voided = true, voided_at = now(), voided_by = v_by, void_reason = btrim(p_reason)
   where id = p_loan_id
   returning *;
end;
$$;

create or replace function public.treasurer_void_loan_payment(p_payment_id uuid, p_reason text, p_fund_entry_id uuid default null)
returns setof public.loan_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 10);
  v_payment public.loan_payments;
  v_loan public.loans;
begin
  select * into v_payment from public.loan_payments where id = p_payment_id;
  if not found then raise exception 'Loan payment not found.'; end if;
  select * into v_loan from public.loans where id = v_payment.loan_id for update;
  if v_loan.group_id is null or not public.is_group_treasurer(v_loan.group_id) then
    raise exception 'Only the treasurer of this group can void its loan payments.';
  end if;
  select * into v_payment from public.loan_payments where id = p_payment_id for update;
  if v_payment.voided then raise exception 'This payment is already voided.'; end if;
  if v_loan.voided then raise exception 'This loan is voided, so its payments are locked.'; end if;
  if exists (
    select 1 from public.loan_payments p
    where p.loan_id = v_payment.loan_id and not p.voided and p.id <> v_payment.id
      and p.created_at > v_payment.created_at
  ) then
    raise exception 'A newer payment exists on this loan. Void the newest payment first.';
  end if;

  if p_fund_entry_id is not null then
    perform public.void_linked_fund_entry(
      p_fund_entry_id, 'loan_repayment', v_payment.amount, v_loan.borrower_id,
      'Loan payment voided: ' || btrim(p_reason), v_by);
  end if;

  update public.loans l
     set principal_paid = greatest(0, l.principal_paid - v_payment.principal_portion),
         interest_paid = greatest(0, l.interest_paid - v_payment.interest_portion),
         last_payment_date = (
           select p.payment_date from public.loan_payments p
           where p.loan_id = l.id and not p.voided and p.id <> v_payment.id
           order by p.created_at desc limit 1
         ),
         status = case when l.status = 'paid' then 'active' else l.status end
   where l.id = v_loan.id;

  return query
  update public.loan_payments
     set voided = true, voided_at = now(), voided_by = v_by, void_reason = btrim(p_reason)
   where id = p_payment_id
   returning *;
end;
$$;

create or replace function public.void_linked_fund_entry(p_entry_id uuid, p_type text, p_amount numeric, p_member_id uuid, p_reason text, p_by text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.fund_entries;
begin
  select * into v_entry from public.fund_entries where id = p_entry_id for update;
  if not found then
    raise exception 'The linked ledger row was not found.';
  end if;
  if auth.uid() is not null and (v_entry.group_id is null or not public.is_group_treasurer(v_entry.group_id)) then
    raise exception 'Only the treasurer of this group can void its ledger rows.';
  end if;
  if v_entry.voided then
    raise exception 'The linked ledger row is already voided.';
  end if;
  if (p_type is null and v_entry.type in ('loan_disbursement', 'loan_repayment'))
     or (p_type is not null and v_entry.type <> p_type)
     or abs(v_entry.amount - p_amount) > 0.01
     or (v_entry.member_id is not null and v_entry.member_id <> p_member_id) then
    raise exception 'The linked ledger row does not match this record.';
  end if;
  update public.fund_entries
     set voided = true,
         voided_at = now(),
         voided_by = p_by,
         void_reason = p_reason,
         audit_trail = coalesce(audit_trail, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object('action', 'void', 'at', now(), 'by', p_by, 'reason', p_reason)
         )
   where id = p_entry_id;
end;
$$;

create or replace function public.treasury_cash_reconciliation()
returns table(total_inflows numeric, total_outflows numeric, cash_on_hand numeric, payments_recorded numeric, repayments_in_ledger numeric, ledger_drift numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_treasurer() then
    raise exception 'Only the treasurer can view cooperative reconciliation';
  end if;

  -- Only the caller's own groups are included.
  return query
  with totals as (
    select
      coalesce((select sum(amount) from public.fund_entries where not voided and direction = 'inflow' and public.is_group_treasurer(group_id)), 0) as inflows,
      coalesce((select sum(amount) from public.fund_entries where not voided and direction = 'outflow' and public.is_group_treasurer(group_id)), 0) as outflows,
      coalesce((select sum(p.amount) from public.loan_payments p
                join public.loans l on l.id = p.loan_id
                where not p.voided and not l.voided and public.is_group_treasurer(l.group_id)), 0) as paid,
      coalesce((select sum(amount) from public.fund_entries
                where not voided and type = 'loan_repayment' and direction = 'inflow' and public.is_group_treasurer(group_id)), 0) as repaid
  )
  select round(inflows, 2), round(outflows, 2), round(inflows - outflows, 2),
         round(paid, 2), round(repaid, 2), round(repaid - paid, 2)
    from totals;
end;
$$;

-- ------------------------------------------------------------------------------
-- 9. Directory: only active members of the caller's own groups
-- ------------------------------------------------------------------------------
drop function if exists public.get_member_directory();
create function public.get_member_directory()
returns table(
  id uuid,
  group_id uuid,
  username text,
  full_name text,
  role text,
  avatar_url text,
  joined_date date,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.group_id, p.username, p.full_name, p.role, p.avatar_url, p.joined_date, p.status
    from public.profiles p
   where p.status = 'active'
     and p.group_id is not null
     and (
       public.is_super_admin()
       or public.is_group_treasurer(p.group_id)
       or exists (
         select 1 from public.profiles me
          where (me.id = auth.uid() or me.auth_user_id = auth.uid())
            and me.status = 'active'
            and me.group_id = p.group_id
       )
     )
   order by p.joined_date asc;
$$;

-- ------------------------------------------------------------------------------
-- 10. Settings read RPC: only the caller's groups are returned
-- ------------------------------------------------------------------------------
create or replace function public.get_app_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.app_settings%rowtype;
  v_groups jsonb;
begin
  select * into v_row from public.app_settings where id = 1;
  if not found then
    return null;
  end if;
  if auth.uid() is null then
    return null;
  end if;

  select coalesce(jsonb_agg(g), '[]'::jsonb) into v_groups
    from jsonb_array_elements(coalesce(v_row.groups, '[]'::jsonb)) g
   where public.is_super_admin()
      or public.is_group_member(
           case when (g ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then (g ->> 'id')::uuid else null end
         )
      or public.is_group_treasurer(
           case when (g ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then (g ->> 'id')::uuid else null end
         )
      or coalesce(g ->> 'ownerAuthUserId', '') = auth.uid()::text;
  if v_groups is null then v_groups := '[]'::jsonb; end if;

  return to_jsonb(v_row) || jsonb_build_object('groups', v_groups);
end;
$$;

-- ------------------------------------------------------------------------------
-- 11. Write-scope triggers (also protect SECURITY DEFINER RPCs)
-- ------------------------------------------------------------------------------
-- Generic: fund_entries, loans, loan_payments, announcements
create or replace function public.enforce_group_treasurer_writes()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_new jsonb;
  v_old jsonb;
  v_group uuid;
  v_member uuid;
begin
  if v_uid is null then
    return coalesce(new, old);
  end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  v_group := nullif(coalesce(v_new ->> 'group_id', v_old ->> 'group_id'), '')::uuid;
  if v_group is null then
    v_member := nullif(coalesce(v_new ->> 'member_id', v_new ->> 'borrower_id', v_old ->> 'member_id', v_old ->> 'borrower_id'), '')::uuid;
    if v_member is not null then
      select group_id into v_group from public.profiles where id = v_member;
    end if;
    if v_group is null and tg_table_name = 'loan_payments' then
      select group_id into v_group from public.loans where id = nullif(coalesce(v_new ->> 'loan_id', v_old ->> 'loan_id'), '')::uuid;
    end if;
    if v_group is null then
      v_group := '00000000-0000-0000-0000-000000000001'::uuid;
    end if;
  end if;

  if public.is_group_treasurer(v_group) then
    return coalesce(new, old);
  end if;

  raise exception 'Only the treasurer of this group can change % records.', tg_table_name using errcode = '42501';
end;
$$;

-- Share requests: group treasurer, or the member's own pending request/cancel
create or replace function public.enforce_share_request_scope()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_new jsonb;
  v_old jsonb;
  v_group uuid;
  v_member uuid;
  v_sv numeric;
  v_rate numeric;
  v_shares numeric;
  v_capital numeric;
begin
  if v_uid is null then
    return coalesce(new, old);
  end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  v_group := nullif(coalesce(v_new ->> 'group_id', v_old ->> 'group_id'), '')::uuid;
  if v_group is null then
    select coalesce(group_id, '00000000-0000-0000-0000-000000000001'::uuid) into v_group
      from public.profiles where id = coalesce(nullif(v_new ->> 'member_id', '')::uuid, nullif(v_old ->> 'member_id', '')::uuid);
  end if;

  if public.is_group_treasurer(v_group) then
    return coalesce(new, old);
  end if;

  if v_group is null then
    raise exception 'Only the treasurer of this group can change share requests.' using errcode = '42501';
  end if;

  v_member := nullif(coalesce(v_new ->> 'member_id', v_old ->> 'member_id'), '')::uuid;

  -- A member may submit their own pending request directly (validated at the
  -- group's own share value / interest rate so the table cannot be used to
  -- under-price shares).
  if tg_op = 'INSERT'
     and v_new ->> 'status' = 'pending'
     and coalesce(v_new ->> 'voided', 'false') <> 'true'
     and coalesce(v_new ->> 'request_type', 'paid') in ('paid', 'committed')
     and v_member is not null
     and exists (
       select 1 from public.profiles p
        where p.id = v_member
          and p.group_id = v_group
          and p.status = 'active'
          and (p.id = v_uid or p.auth_user_id = v_uid)
     )
  then
    select gp.share_value, gp.monthly_interest_rate into v_sv, v_rate from public.group_policy(v_group) gp;
    v_sv := round(coalesce(nullif(v_sv, 0), 2000), 2);
    v_rate := round(coalesce(nullif(v_rate, 0), 10), 2);
    v_shares := round(coalesce(nullif(v_new ->> 'shares_count', '')::numeric, 0), 2);
    v_capital := round((v_shares * v_sv)::numeric, 2);
    if v_shares <= 0 or v_shares > 500 then
      raise exception 'Shares count must be greater than 0 and at most 500.';
    elsif round(coalesce(nullif(v_new ->> 'per_share_value', '')::numeric, 0), 2) <> v_sv then
      raise exception 'Per-share value must match this group''s policy.';
    elsif coalesce(v_new ->> 'request_type', 'paid') = 'paid' then
      if abs(coalesce(nullif(v_new ->> 'amount', '')::numeric, 0) - v_capital) > 0.01
         or coalesce(nullif(v_new ->> 'advance_interest_rate', '')::numeric, 0) <> 0
         or coalesce(nullif(v_new ->> 'advance_interest_amount', '')::numeric, 0) <> 0 then
        raise exception 'Paid share request amounts must match this group''s policy.';
      end if;
    else
      if round(coalesce(nullif(v_new ->> 'advance_interest_rate', '')::numeric, 0), 2) <> v_rate
         or abs(coalesce(nullif(v_new ->> 'advance_interest_amount', '')::numeric, 0) - round((v_capital * (v_rate / 100.0))::numeric, 2)) > 0.01
         or abs(coalesce(nullif(v_new ->> 'amount', '')::numeric, 0) - round((v_capital * (v_rate / 100.0))::numeric, 2)) > 0.01
         or v_new ->> 'fund_entry_id' is not null then
        raise exception 'Committed share request amounts must match this group''s policy.';
      end if;
    end if;
    return new;
  end if;

  -- A member may cancel their own pending request and change nothing else.
  if tg_op = 'UPDATE'
     and v_old ->> 'status' = 'pending'
     and v_new ->> 'status' = 'cancelled'
     and coalesce(v_old ->> 'voided', 'false') <> 'true'
     and v_new - 'status' - 'reviewed_by' - 'reviewed_at' - 'review_notes'
         = v_old - 'status' - 'reviewed_by' - 'reviewed_at' - 'review_notes'
     and exists (
       select 1 from public.profiles p
        where p.id = v_member and (p.id = v_uid or p.auth_user_id = v_uid)
     )
  then
    return new;
  end if;

  raise exception 'Only the treasurer of this group can change share requests.' using errcode = '42501';
end;
$$;

-- Loan applications: group treasurer, borrower submitting own application,
-- borrower/co-maker limited responses (guard trigger enforces the fields).
create or replace function public.enforce_loan_application_scope()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_new jsonb;
  v_old jsonb;
  v_group uuid;
begin
  if v_uid is null then
    return coalesce(new, old);
  end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  v_group := nullif(coalesce(v_new ->> 'group_id', v_old ->> 'group_id'), '')::uuid;
  if v_group is null then
    select group_id into v_group from public.profiles
     where id = coalesce(nullif(v_new ->> 'borrower_id', '')::uuid, nullif(v_old ->> 'borrower_id', '')::uuid);
  end if;

  if v_group is not null and public.is_group_treasurer(v_group) then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT'
     and coalesce(v_new ->> 'status', 'pending') = 'pending'
     and exists (
       select 1 from public.profiles p
        where p.id = nullif(v_new ->> 'borrower_id', '')::uuid
          and p.group_id = v_group
          and p.status = 'active'
          and (p.id = v_uid or p.auth_user_id = v_uid)
     )
  then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and exists (
       select 1 from public.profiles p
        where p.id in (nullif(v_old ->> 'borrower_id', '')::uuid, nullif(v_old ->> 'co_maker_id', '')::uuid)
          and (p.id = v_uid or p.auth_user_id = v_uid)
     )
  then
    return new;
  end if;

  raise exception 'Only the treasurer of this group can change loan applications.' using errcode = '42501';
end;
$$;

-- Announcements: stamp the creating treasurer's group when not supplied.
create or replace function public.stamp_announcement_group()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.group_id is null then
    select p.group_id into new.group_id
      from public.profiles p
     where (p.id = auth.uid() or p.auth_user_id = auth.uid())
       and p.role = 'treasurer'
       and p.status = 'active'
       and p.group_id is not null
     limit 1;
    if new.group_id is null then
      select g.id into new.group_id
        from public.groups g
       where g.owner_auth_user_id = auth.uid()
       order by g.created_at asc nulls last
       limit 1;
    end if;
    if new.group_id is null then
      new.group_id := '00000000-0000-0000-0000-000000000001'::uuid;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_stamp_announcement_group on public.announcements;
create trigger trg_stamp_announcement_group before insert on public.announcements
  for each row execute function public.stamp_announcement_group();

drop trigger if exists trg_zz_enforce_fund_entries_scope on public.fund_entries;
create trigger trg_zz_enforce_fund_entries_scope before insert or update or delete on public.fund_entries
  for each row execute function public.enforce_group_treasurer_writes();

drop trigger if exists trg_zz_enforce_loans_scope on public.loans;
create trigger trg_zz_enforce_loans_scope before insert or update or delete on public.loans
  for each row execute function public.enforce_group_treasurer_writes();

drop trigger if exists trg_zz_enforce_loan_payments_scope on public.loan_payments;
create trigger trg_zz_enforce_loan_payments_scope before insert or update or delete on public.loan_payments
  for each row execute function public.enforce_group_treasurer_writes();

drop trigger if exists trg_zz_enforce_announcements_scope on public.announcements;
create trigger trg_zz_enforce_announcements_scope before insert or update or delete on public.announcements
  for each row execute function public.enforce_group_treasurer_writes();

drop trigger if exists trg_zz_enforce_share_requests_scope on public.share_requests;
create trigger trg_zz_enforce_share_requests_scope before insert or update or delete on public.share_requests
  for each row execute function public.enforce_share_request_scope();

drop trigger if exists trg_zz_enforce_loan_applications_scope on public.loan_applications;
create trigger trg_zz_enforce_loan_applications_scope before insert or update or delete on public.loan_applications
  for each row execute function public.enforce_loan_application_scope();

-- Profiles: only a group treasurer (or super admin via RPC) may change
-- privileged fields; members may only maintain their own contact details.
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  -- Service role / internal SQL / SECURITY DEFINER maintenance is trusted.
  if v_uid is null or current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if public.is_super_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Self-onboarding: a plain, unassigned member profile for the caller only.
    if (new.id = v_uid or new.auth_user_id = v_uid)
       and new.role = 'member'
       and new.group_id is null
       and coalesce(new.committed_shares, 0) = 0
       and coalesce(new.committed_capital, 0) = 0
       and new.credit_limit is null
       and new.generated_password is null
    then
      return new;
    end if;
    -- A group treasurer enrolling a plain member inside their own group.
    if new.group_id is not null
       and public.is_group_treasurer(new.group_id)
       and new.role = 'member'
       and new.auth_user_id is null
    then
      return new;
    end if;
    raise exception 'Only a group treasurer can add a member profile.' using errcode = '42501';
  end if;

  -- A group treasurer may edit profiles in their own group, but can never
  -- change the account role, move a profile to another group, or re-link logins.
  -- Role changes belong to the super admin only (set_account_role RPC).
  if old.group_id is not null and public.is_group_treasurer(old.group_id) then
    if new.role is distinct from old.role
       or new.group_id is distinct from old.group_id
       or new.auth_user_id is distinct from old.auth_user_id
       or new.email is distinct from old.email
       or new.username is distinct from old.username
       or new.joined_date is distinct from old.joined_date
    then
      raise exception 'Only the super admin can change account roles; group membership and login fields are protected.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Self-service: update own contact details, link own auth identity on first
  -- sign-in, fill a missing email from the login, clear a temporary password.
  if old.id = v_uid or old.auth_user_id = v_uid then
    if new.role is not distinct from old.role
       and new.status is not distinct from old.status
       and new.group_id is not distinct from old.group_id
       and new.committed_shares is not distinct from old.committed_shares
       and new.committed_capital is not distinct from old.committed_capital
       and new.credit_limit is not distinct from old.credit_limit
       and new.joined_date is not distinct from old.joined_date
       and new.username is not distinct from old.username
       and new.suspended_at is not distinct from old.suspended_at
       and new.suspended_by is not distinct from old.suspended_by
       and new.suspend_reason is not distinct from old.suspend_reason
       and (new.auth_user_id is not distinct from old.auth_user_id
            or (old.auth_user_id is null and new.auth_user_id = v_uid))
       and (new.email is not distinct from old.email
            or (old.email is null and (new.email is null
                or lower(new.email) = lower(coalesce(auth.jwt() ->> 'email', '')))))
       and (new.generated_password is not distinct from old.generated_password
            or new.generated_password is null)
    then
      return new;
    end if;
  end if;

  raise exception 'Only the treasurer of this group can change this profile field.' using errcode = '42501';
end;
$$;

drop trigger if exists trg_guard_profile_privileges on public.profiles;
create trigger trg_guard_profile_privileges before insert or update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- Groups: ownership is immutable from the app, and each treasurer owns <= 3 groups.
create or replace function public.enforce_group_owner_rules()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if old.owner_auth_user_id is not null and new.owner_auth_user_id is distinct from old.owner_auth_user_id and auth.uid() is not null then
      raise exception 'Group ownership cannot be reassigned.' using errcode = '42501';
    end if;
  end if;
  if new.owner_auth_user_id is not null then
    if (select count(*) from public.groups g where g.owner_auth_user_id = new.owner_auth_user_id and g.id <> new.id) >= 3 then
      raise exception 'Each treasurer can create up to 3 groups only.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_group_owner_rules on public.groups;
create trigger trg_enforce_group_owner_rules before insert or update on public.groups
  for each row execute function public.enforce_group_owner_rules();

-- app_settings.groups JSON: a non-super-admin can only add or change entries
-- for groups they are the treasurer of / own, and can never remove entries that
-- belong to another group.
create or replace function public.guard_app_settings_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old jsonb := coalesce(old.groups, '[]'::jsonb);
  v_new jsonb := coalesce(new.groups, '[]'::jsonb);
  v_entry jsonb;
  v_old_entry jsonb;
  v_id uuid;
  v_owner text;
begin
  if v_uid is null or public.is_super_admin() then
    return new;
  end if;
  if not public.is_treasurer() then
    raise exception 'Only a treasurer can change settings.' using errcode = '42501';
  end if;

  -- Added or changed entries.
  for v_entry in select value from jsonb_array_elements(v_new) loop
    v_id := case when (v_entry ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 then (v_entry ->> 'id')::uuid else null end;
    v_owner := coalesce(v_entry ->> 'ownerAuthUserId', '');
    select value into v_old_entry
      from jsonb_array_elements(v_old)
     where lower(coalesce(value ->> 'id', '')) = lower(coalesce(v_entry ->> 'id', ''))
     limit 1;
    if v_old_entry is null then
      if v_id is null
         or v_owner <> v_uid::text
         or not (public.is_group_treasurer(v_id)
                 or exists (select 1 from public.groups g where g.id = v_id and g.owner_auth_user_id = v_uid)) then
        raise exception 'You can only add settings for your own group.' using errcode = '42501';
      end if;
    elsif v_old_entry is distinct from v_entry then
      if v_id is null
         or (coalesce(v_old_entry ->> 'ownerAuthUserId', '') <> ''
             and coalesce(v_old_entry ->> 'ownerAuthUserId', '') <> v_uid::text)
         or not (public.is_group_treasurer(v_id) or coalesce(v_old_entry ->> 'ownerAuthUserId', '') = v_uid::text) then
        raise exception 'You can only change settings for your own groups.' using errcode = '42501';
      end if;
    end if;
  end loop;

  -- Removed entries.
  for v_entry in select value from jsonb_array_elements(v_old) loop
    if not exists (
      select 1 from jsonb_array_elements(v_new)
       where lower(coalesce(value ->> 'id', '')) = lower(coalesce(v_entry ->> 'id', ''))
    ) then
      v_id := case when (v_entry ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   then (v_entry ->> 'id')::uuid else null end;
      if v_id is null
         or not (public.is_group_treasurer(v_id) or coalesce(v_entry ->> 'ownerAuthUserId', '') = v_uid::text) then
        raise exception 'You cannot remove another group''s settings.' using errcode = '42501';
      end if;
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_guard_app_settings_update on public.app_settings;
create trigger trg_guard_app_settings_update before update on public.app_settings
  for each row execute function public.guard_app_settings_update();

-- ------------------------------------------------------------------------------
-- 12. Row level security policies
-- ------------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.announcements enable row level security;
alter table public.groups enable row level security;
alter table public.fund_entries enable row level security;
alter table public.share_requests enable row level security;
alter table public.loan_applications enable row level security;
alter table public.loans enable row level security;
alter table public.loan_payments enable row level security;
alter table public.app_settings enable row level security;

-- profiles
drop policy if exists "Treasurers can manage all profiles" on public.profiles;
drop policy if exists "profiles_select" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_select_super_admin" on public.profiles;
drop policy if exists "profiles_select_group_treasurer" on public.profiles;
drop policy if exists "profiles_select_group_member" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_manage_group_treasurer" on public.profiles;

create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using (id = auth.uid() or auth_user_id = auth.uid());
create policy "profiles_select_super_admin" on public.profiles
  for select to authenticated
  using (public.is_super_admin());
create policy "profiles_select_group_treasurer" on public.profiles
  for select to authenticated
  using (group_id is not null and public.is_group_treasurer(group_id));
create policy "profiles_select_group_member" on public.profiles
  for select to authenticated
  using (group_id is not null and status = 'active' and public.is_group_member(group_id));
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((id = auth.uid() or auth_user_id = auth.uid()) and group_id is null and role = 'member');
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = auth.uid() or auth_user_id = auth.uid())
  with check (id = auth.uid() or auth_user_id = auth.uid());
create policy "profiles_manage_group_treasurer" on public.profiles
  for all to authenticated
  using (group_id is not null and public.is_group_treasurer(group_id))
  with check (group_id is not null and public.is_group_treasurer(group_id));

-- member_credentials (treasurer of the member's group; self may delete own)
drop policy if exists "member_credentials_treasurer_select" on public.member_credentials;
drop policy if exists "member_credentials_treasurer_insert" on public.member_credentials;
drop policy if exists "member_credentials_treasurer_update" on public.member_credentials;
drop policy if exists "member_credentials_treasurer_delete" on public.member_credentials;
drop policy if exists "member_credentials_self_delete" on public.member_credentials;

create policy "member_credentials_treasurer_select" on public.member_credentials
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = profile_id and p.group_id is not null and public.is_group_treasurer(p.group_id)));
create policy "member_credentials_treasurer_insert" on public.member_credentials
  for insert to authenticated
  with check (exists (select 1 from public.profiles p where p.id = profile_id and p.group_id is not null and public.is_group_treasurer(p.group_id)));
create policy "member_credentials_treasurer_update" on public.member_credentials
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = profile_id and p.group_id is not null and public.is_group_treasurer(p.group_id)))
  with check (exists (select 1 from public.profiles p where p.id = profile_id and p.group_id is not null and public.is_group_treasurer(p.group_id)));
create policy "member_credentials_treasurer_delete" on public.member_credentials
  for delete to authenticated
  using (exists (select 1 from public.profiles p where p.id = profile_id and p.group_id is not null and public.is_group_treasurer(p.group_id)));
create policy "member_credentials_self_delete" on public.member_credentials
  for delete to authenticated
  using (exists (select 1 from public.profiles p where p.id = profile_id and (p.id = auth.uid() or p.auth_user_id = auth.uid())));

-- announcements
drop policy if exists "Treasurers manage announcements" on public.announcements;
drop policy if exists "All authenticated members view announcements" on public.announcements;
drop policy if exists "announcements_select_group" on public.announcements;
drop policy if exists "announcements_manage_group_treasurer" on public.announcements;

create policy "announcements_select_group" on public.announcements
  for select to authenticated
  using (group_id is not null and (public.is_group_member(group_id) or public.is_group_treasurer(group_id)));
create policy "announcements_manage_group_treasurer" on public.announcements
  for all to authenticated
  using (group_id is not null and public.is_group_treasurer(group_id))
  with check (group_id is not null and public.is_group_treasurer(group_id));

-- groups
drop policy if exists "Treasurers can manage groups" on public.groups;
drop policy if exists "All authenticated users view groups" on public.groups;
drop policy if exists "groups_select_own" on public.groups;
drop policy if exists "groups_insert_owner" on public.groups;
drop policy if exists "groups_update_owner" on public.groups;
drop policy if exists "groups_delete_owner" on public.groups;

create policy "groups_select_own" on public.groups
  for select to authenticated
  using (public.is_super_admin() or public.is_group_treasurer(id) or public.is_group_member(id) or owner_auth_user_id = auth.uid());
create policy "groups_insert_owner" on public.groups
  for insert to authenticated
  with check (public.is_treasurer() and owner_auth_user_id = auth.uid() and id <> '00000000-0000-0000-0000-000000000001'::uuid);
create policy "groups_update_owner" on public.groups
  for update to authenticated
  using (owner_auth_user_id = auth.uid() or public.is_group_treasurer(id))
  with check (owner_auth_user_id = auth.uid() or public.is_group_treasurer(id));
create policy "groups_delete_owner" on public.groups
  for delete to authenticated
  using (owner_auth_user_id = auth.uid());

-- fund_entries
drop policy if exists "fund_entries_select_group" on public.fund_entries;
drop policy if exists "fund_entries_manage_group_treasurer" on public.fund_entries;

create policy "fund_entries_select_group" on public.fund_entries
  for select to authenticated
  using (group_id is not null and (public.is_group_member(group_id) or public.is_group_treasurer(group_id)));
create policy "fund_entries_manage_group_treasurer" on public.fund_entries
  for all to authenticated
  using (group_id is not null and public.is_group_treasurer(group_id))
  with check (group_id is not null and public.is_group_treasurer(group_id));

-- share_requests
drop policy if exists "share_requests_manage_treasurer" on public.share_requests;
drop policy if exists "share_requests_select" on public.share_requests;
drop policy if exists "share_requests_insert_member" on public.share_requests;

create policy "share_requests_select" on public.share_requests
  for select to authenticated
  using (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id = share_requests.member_id and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ));
create policy "share_requests_insert_member" on public.share_requests
  for insert to authenticated
  with check (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id = share_requests.member_id and p.status = 'active' and p.group_id = share_requests.group_id and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ));
create policy "share_requests_manage_treasurer" on public.share_requests
  for all to authenticated
  using (group_id is not null and public.is_group_treasurer(group_id))
  with check (group_id is not null and public.is_group_treasurer(group_id));

-- loan_applications
drop policy if exists "loan_apps_insert" on public.loan_applications;
drop policy if exists "loan_apps_select" on public.loan_applications;
drop policy if exists "loan_apps_update" on public.loan_applications;

create policy "loan_apps_select" on public.loan_applications
  for select to authenticated
  using (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id in (loan_applications.borrower_id, loan_applications.co_maker_id) and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ));
create policy "loan_apps_insert" on public.loan_applications
  for insert to authenticated
  with check (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id = loan_applications.borrower_id and p.status = 'active' and p.group_id = loan_applications.group_id and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ));
create policy "loan_apps_update" on public.loan_applications
  for update to authenticated
  using (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id in (loan_applications.borrower_id, loan_applications.co_maker_id) and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ))
  with check (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id in (loan_applications.borrower_id, loan_applications.co_maker_id) and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ));

-- loans
drop policy if exists "loans_manage_treasurer" on public.loans;
drop policy if exists "loans_select" on public.loans;

create policy "loans_select" on public.loans
  for select to authenticated
  using (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id in (loans.borrower_id, loans.co_maker_id) and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ));
create policy "loans_manage_treasurer" on public.loans
  for all to authenticated
  using (group_id is not null and public.is_group_treasurer(group_id))
  with check (group_id is not null and public.is_group_treasurer(group_id));

-- loan_payments
drop policy if exists "loan_payments_manage_treasurer" on public.loan_payments;
drop policy if exists "loan_payments_select" on public.loan_payments;

create policy "loan_payments_select" on public.loan_payments
  for select to authenticated
  using (group_id is not null and (
    public.is_group_treasurer(group_id)
    or exists (select 1 from public.profiles p where p.id = loan_payments.borrower_id and (p.id = auth.uid() or p.auth_user_id = auth.uid()))
  ));
create policy "loan_payments_manage_treasurer" on public.loan_payments
  for all to authenticated
  using (group_id is not null and public.is_group_treasurer(group_id))
  with check (group_id is not null and public.is_group_treasurer(group_id));

-- app_settings: the raw row is only readable by treasurers and the super admin.
-- Everyone else reads their own slice through get_app_settings().
drop policy if exists "All authenticated users view settings" on public.app_settings;
drop policy if exists "Treasurers can update app settings" on public.app_settings;
drop policy if exists "app_settings_select_managers" on public.app_settings;

create policy "app_settings_select_managers" on public.app_settings
  for select to authenticated
  using (public.is_treasurer() or public.is_super_admin());
create policy "Treasurers can update app settings" on public.app_settings
  for update to authenticated
  using (public.is_treasurer())
  with check (public.is_treasurer());

-- ------------------------------------------------------------------------------
-- 13. Function grants
-- ------------------------------------------------------------------------------
revoke all on function public.claim_group_invite(text) from anon, public;
grant execute on function public.claim_group_invite(text) to authenticated, service_role;
revoke all on function public.set_account_role(uuid, text) from anon, public;
grant execute on function public.set_account_role(uuid, text) to authenticated, service_role;
revoke all on function public.promote_to_treasurer(text) from anon, public;
grant execute on function public.promote_to_treasurer(text) to authenticated, service_role;
revoke all on function public.demote_to_member(text) from anon, public;
grant execute on function public.demote_to_member(text) to authenticated, service_role;
revoke all on function public.get_member_directory() from anon, public;
grant execute on function public.get_member_directory() to authenticated, service_role;
revoke all on function public.get_app_settings() from anon, public;
grant execute on function public.get_app_settings() to authenticated, service_role;
revoke all on function public.ensure_my_profile() from anon, public;
grant execute on function public.ensure_my_profile() to authenticated, service_role;
revoke all on function public.member_request_shares(numeric, text, text, text) from anon, public;
grant execute on function public.member_request_shares(numeric, text, text, text) to authenticated, service_role;
revoke all on function public.member_cancel_share_request(uuid) from anon, public;
grant execute on function public.member_cancel_share_request(uuid) to authenticated, service_role;
revoke all on function public.member_change_password(uuid, text) from anon, public;
grant execute on function public.member_change_password(uuid, text) to authenticated, service_role;
revoke all on function public.member_login(text, text) from public;
grant execute on function public.member_login(text, text) to anon, authenticated, service_role;
revoke all on function public.treasurer_create_committed_share_request(uuid, numeric, boolean, text, text, date) from anon, public;
grant execute on function public.treasurer_create_committed_share_request(uuid, numeric, boolean, text, text, date) to authenticated, service_role;
revoke all on function public.treasurer_review_share_request(uuid, text, text, date) from anon, public;
grant execute on function public.treasurer_review_share_request(uuid, text, text, date) to authenticated, service_role;
revoke all on function public.treasurer_settle_committed_shares(uuid, numeric, text, text, date) from anon, public;
grant execute on function public.treasurer_settle_committed_shares(uuid, numeric, text, text, date) to authenticated, service_role;
revoke all on function public.treasurer_edit_share_request(uuid, text, text, text) from anon, public;
grant execute on function public.treasurer_edit_share_request(uuid, text, text, text) to authenticated, service_role;
revoke all on function public.treasurer_void_share_request(uuid, text) from anon, public;
grant execute on function public.treasurer_void_share_request(uuid, text) to authenticated, service_role;
revoke all on function public.treasurer_void_loan(uuid, text, uuid) from anon, public;
grant execute on function public.treasurer_void_loan(uuid, text, uuid) to authenticated, service_role;
revoke all on function public.treasurer_void_loan_payment(uuid, text, uuid) from anon, public;
grant execute on function public.treasurer_void_loan_payment(uuid, text, uuid) to authenticated, service_role;
revoke all on function public.void_linked_fund_entry(uuid, text, numeric, uuid, text, text) from anon, public;
grant execute on function public.void_linked_fund_entry(uuid, text, numeric, uuid, text, text) to authenticated, service_role;
revoke all on function public.treasury_cash_reconciliation() from anon, public;
grant execute on function public.treasury_cash_reconciliation() to authenticated, service_role;
revoke all on function public.cancel_loan_application(uuid, text) from anon, public;
grant execute on function public.cancel_loan_application(uuid, text) to authenticated, service_role;
revoke all on function public.respond_co_maker_request(uuid, text, text) from anon, public;
grant execute on function public.respond_co_maker_request(uuid, text, text) to authenticated, service_role;

commit;
