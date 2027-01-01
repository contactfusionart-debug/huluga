-- ============================================================================
-- Migration: Super Admin Treasurer Group Access Restrictions (2027-01-01)
-- Allows the Super Admin to lock a treasurer account to specific allowed
-- group(s) (and optionally block creating additional groups) so a treasurer
-- cannot mistakenly access or switch into different groups.
-- Enforced both in PostgreSQL RLS / helper functions AND in the frontend UI.
-- ============================================================================

-- Fix legacy single-group index `one_treasurer_only` that blocked promoting a
-- second treasurer for a different group. Enforce at most ONE treasurer per
-- group (when group_id IS NOT NULL) while allowing multiple account-level
-- treasurers across separate groups.
drop index if exists public.one_treasurer_only;
create unique index if not exists one_treasurer_per_group
  on public.profiles (group_id)
  where role = 'treasurer' and group_id is not null;
create unique index if not exists uq_account_level_treasurer_per_auth
  on public.profiles (auth_user_id)
  where role = 'treasurer' and group_id is null and auth_user_id is not null;

create table if not exists public.treasurer_group_restrictions (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  is_restricted boolean not null default false,
  allowed_group_ids uuid[] not null default '{}',
  can_create_groups boolean not null default true,
  notes text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table public.treasurer_group_restrictions enable row level security;

drop policy if exists tgr_select_self_or_admin on public.treasurer_group_restrictions;
create policy tgr_select_self_or_admin
  on public.treasurer_group_restrictions
  for select
  using (public.is_super_admin() or auth_user_id = auth.uid());

drop policy if exists tgr_manage_super_admin on public.treasurer_group_restrictions;
create policy tgr_manage_super_admin
  on public.treasurer_group_restrictions
  for all
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- Helper: true when the user is allowed to access p_group_id.
-- Super admin always returns true. If no active restriction row exists for
-- p_auth_uid, returns true (default unrestricted behavior).
create or replace function public.is_group_access_allowed(
  p_group_id uuid,
  p_auth_uid uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    case
      when p_group_id is null then false
      when p_auth_uid is null then false
      when public.is_super_admin() then true
      else not exists (
        select 1
          from public.treasurer_group_restrictions r
         where r.auth_user_id = p_auth_uid
           and r.is_restricted = true
           and not (p_group_id = any(coalesce(r.allowed_group_ids, '{}'::uuid[])))
      )
    end;
$function$;

-- Helper: true when the user is allowed to create new groups.
create or replace function public.can_user_create_group(
  p_auth_uid uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    case
      when p_auth_uid is null then false
      when public.is_super_admin() then true
      else not exists (
        select 1
          from public.treasurer_group_restrictions r
         where r.auth_user_id = p_auth_uid
           and r.is_restricted = true
           and r.can_create_groups = false
      )
    end;
$function$;

-- Enforce group access restriction inside is_group_treasurer()
create or replace function public.is_group_treasurer(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.is_group_access_allowed(p_group_id, auth.uid()) and (
    exists (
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
    )
  );
$function$;

-- Enforce group access restriction inside is_group_member()
create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.is_group_access_allowed(p_group_id, auth.uid()) and exists (
    select 1 from public.profiles p
     where (p.id = auth.uid() or p.auth_user_id = auth.uid())
       and p.group_id = p_group_id
       and p.status = 'active'
  );
$function$;

-- Enforce group access restriction inside get_app_settings()
create or replace function public.get_app_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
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
      or (
        public.is_group_access_allowed(
          case when (g ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               then (g ->> 'id')::uuid else null end,
          auth.uid()
        )
        and (
          public.is_group_member(
            case when (g ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 then (g ->> 'id')::uuid else null end
          )
          or public.is_group_treasurer(
            case when (g ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 then (g ->> 'id')::uuid else null end
          )
          or coalesce(g ->> 'ownerAuthUserId', '') = auth.uid()::text
        )
      );
  if v_groups is null then v_groups := '[]'::jsonb; end if;

  return to_jsonb(v_row) || jsonb_build_object('groups', v_groups);
end;
$function$;

-- Tighten groups RLS policies so restricted treasurers cannot view, create,
-- update, or delete groups outside their allowed list.
drop policy if exists groups_select_own on public.groups;
create policy groups_select_own
  on public.groups
  for select
  using (
    public.is_super_admin()
    or (
      public.is_group_access_allowed(id, auth.uid())
      and (
        public.is_group_treasurer(id)
        or public.is_group_member(id)
        or owner_auth_user_id = auth.uid()
      )
    )
  );

drop policy if exists groups_insert_owner on public.groups;
create policy groups_insert_owner
  on public.groups
  for insert
  with check (
    public.is_super_admin()
    or (
      owner_auth_user_id = auth.uid()
      and public.can_user_create_group(auth.uid())
    )
  );

drop policy if exists groups_update_owner on public.groups;
create policy groups_update_owner
  on public.groups
  for update
  using (
    public.is_super_admin()
    or (
      public.is_group_access_allowed(id, auth.uid())
      and (owner_auth_user_id = auth.uid() or public.is_group_treasurer(id))
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.is_group_access_allowed(id, auth.uid())
      and (owner_auth_user_id = auth.uid() or public.is_group_treasurer(id))
    )
  );

drop policy if exists groups_delete_owner on public.groups;
create policy groups_delete_owner
  on public.groups
  for delete
  using (
    public.is_super_admin()
    or (
      owner_auth_user_id = auth.uid()
      and public.is_group_access_allowed(id, auth.uid())
    )
  );

-- RPC for Super Admin to set/update or clear a treasurer's group restrictions.
create or replace function public.admin_set_treasurer_group_restriction(
  p_auth_user_id uuid,
  p_is_restricted boolean,
  p_allowed_group_ids uuid[] default '{}',
  p_can_create_groups boolean default false,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_clean_ids uuid[];
  v_missing integer := 0;
  v_row public.treasurer_group_restrictions%rowtype;
begin
  if not public.is_super_admin() then
    raise exception 'Super admin only';
  end if;

  if p_auth_user_id is null then
    raise exception 'Account auth_user_id is required.';
  end if;

  if not exists (select 1 from auth.users where id = p_auth_user_id) then
    raise exception 'Auth account not found. Ask the treasurer to sign in with Google first.';
  end if;

  -- Deduplicate and strip nulls from allowed_group_ids
  select coalesce(array_agg(distinct g_id), '{}'::uuid[])
    into v_clean_ids
    from unnest(coalesce(p_allowed_group_ids, '{}'::uuid[])) as g_id
   where g_id is not null;

  if coalesce(p_is_restricted, false) then
    if coalesce(array_length(v_clean_ids, 1), 0) = 0 then
      raise exception 'Select at least one allowed group when restricting a treasurer.';
    end if;

    select count(*)
      into v_missing
      from unnest(v_clean_ids) as g_id
     where not exists (select 1 from public.groups g where g.id = g_id);

    if v_missing > 0 then
      raise exception 'One or more selected groups do not exist.';
    end if;
  end if;

  insert into public.treasurer_group_restrictions (
    auth_user_id,
    is_restricted,
    allowed_group_ids,
    can_create_groups,
    notes,
    updated_by,
    updated_at
  ) values (
    p_auth_user_id,
    coalesce(p_is_restricted, false),
    case when coalesce(p_is_restricted, false) then v_clean_ids else '{}'::uuid[] end,
    case when coalesce(p_is_restricted, false) then coalesce(p_can_create_groups, false) else true end,
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid(),
    now()
  )
  on conflict (auth_user_id) do update
    set is_restricted = excluded.is_restricted,
        allowed_group_ids = excluded.allowed_group_ids,
        can_create_groups = excluded.can_create_groups,
        notes = excluded.notes,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'auth_user_id', v_row.auth_user_id,
    'is_restricted', v_row.is_restricted,
    'allowed_group_ids', v_row.allowed_group_ids,
    'can_create_groups', v_row.can_create_groups,
    'notes', v_row.notes,
    'updated_at', v_row.updated_at
  );
end;
$function$;

-- RPC for any signed-in user to read their own active group restriction.
create or replace function public.get_my_group_restriction()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(
    (
      select jsonb_build_object(
        'is_restricted', r.is_restricted,
        'allowed_group_ids', coalesce(r.allowed_group_ids, '{}'::uuid[]),
        'can_create_groups', r.can_create_groups,
        'notes', r.notes
      )
        from public.treasurer_group_restrictions r
       where r.auth_user_id = auth.uid()
    ),
    jsonb_build_object(
      'is_restricted', false,
      'allowed_group_ids', '{}'::uuid[],
      'can_create_groups', true,
      'notes', null
    )
  );
$function$;

grant select on public.treasurer_group_restrictions to authenticated;
grant execute on function public.is_group_access_allowed(uuid, uuid) to authenticated;
grant execute on function public.can_user_create_group(uuid) to authenticated;
grant execute on function public.admin_set_treasurer_group_restriction(uuid, boolean, uuid[], boolean, text) to authenticated;
grant execute on function public.get_my_group_restriction() to authenticated;
