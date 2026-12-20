-- Huluga: treasurer-owned groups + invites + memberships (2026-12-20)
begin;

-- Groups: owner
alter table public.groups add column if not exists owner_auth_user_id uuid;
alter table public.groups add column if not exists owner_profile_id uuid references public.profiles(id) on delete set null;
create index if not exists idx_groups_owner_auth_user_id on public.groups(owner_auth_user_id);

-- Profiles: link to auth user (one auth user can have a profile per group)
alter table public.profiles add column if not exists auth_user_id uuid;
alter table public.profiles add column if not exists email text;
create index if not exists idx_profiles_auth_user_id on public.profiles(auth_user_id);
create unique index if not exists uq_profiles_group_auth_user on public.profiles(group_id, auth_user_id) where auth_user_id is not null;

-- Invites
create table if not exists public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  invited_email text,
  full_name text not null,
  phone_number text,
  role text not null default 'member' check (role in ('member','treasurer')),
  committed_shares numeric,
  committed_capital numeric,
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  invited_by_profile_id uuid references public.profiles(id) on delete set null,
  invited_by_auth_user_id uuid,
  accepted_auth_user_id uuid,
  accepted_profile_id uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_group_invites_group_id on public.group_invites(group_id);
create index if not exists idx_group_invites_status on public.group_invites(status);

-- Helper: is super admin
create or replace function public.is_super_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email','')) = 'nftxpecialist@gmail.com';
$$;

-- Claim invite (security definer so a newly signed-in user can join)
create or replace function public.claim_group_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email',''));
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
  v_hash := encode(digest(trim(p_token), 'sha256'), 'hex');

  select * into v_inv from public.group_invites where token_hash = v_hash for update;
  if not found then raise exception 'Invite not found'; end if;
  if v_inv.status = 'accepted' then
    if v_inv.accepted_auth_user_id = v_uid and v_inv.accepted_profile_id is not null then
      select * into v_profile from public.profiles where id = v_inv.accepted_profile_id;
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

  select * into v_profile from public.profiles where group_id = v_inv.group_id and auth_user_id = v_uid limit 1;
  if not found then
    v_name := coalesce(nullif(trim(v_inv.full_name),''), split_part(v_email,'@',1), 'Member');
    v_username := lower(regexp_replace(split_part(coalesce(nullif(v_email,''), v_name), '@', 1), '[^a-z0-9_]+', '_', 'g'));
    if length(v_username) < 3 then v_username := 'member_' || substr(v_uid::text,1,8); end if;
    if exists (select 1 from public.profiles where username = v_username) then
      v_username := v_username || '_' || substr(v_uid::text,1,6);
    end if;
    insert into public.profiles (
      id, group_id, auth_user_id, email, username, full_name, role, status, joined_date, phone_number, committed_shares, committed_capital
    ) values (
      v_uid, v_inv.group_id, v_uid, nullif(v_email,''), v_username, v_name, v_inv.role, 'active', current_date, v_inv.phone_number, v_inv.committed_shares, v_inv.committed_capital
    )
    on conflict (id) do update set
      auth_user_id = excluded.auth_user_id,
      email = coalesce(public.profiles.email, excluded.email),
      group_id = coalesce(public.profiles.group_id, excluded.group_id)
    returning * into v_profile;

    if v_profile.group_id <> v_inv.group_id then
      insert into public.profiles (
        group_id, auth_user_id, email, username, full_name, role, status, joined_date, phone_number, committed_shares, committed_capital
      ) values (
        v_inv.group_id, v_uid, nullif(v_email,''), v_username || '_' || substr(v_inv.group_id::text,1,4), v_name, v_inv.role, 'active', current_date, v_inv.phone_number, v_inv.committed_shares, v_inv.committed_capital
      ) returning * into v_profile;
    end if;
  else
    update public.profiles set email = coalesce(email, nullif(v_email,'')), status = 'active' where id = v_profile.id;
  end if;

  update public.group_invites
    set status = 'accepted', accepted_at = now(), accepted_auth_user_id = v_uid, accepted_profile_id = v_profile.id
    where id = v_inv.id;

  return jsonb_build_object('ok', true, 'group_id', v_inv.group_id, 'profile_id', v_profile.id, 'role', v_profile.role);
end;
$$;

grant execute on function public.claim_group_invite(text) to authenticated;
grant execute on function public.is_super_admin() to authenticated;

commit;
