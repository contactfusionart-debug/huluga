-- ==============================================================================
-- 2026-12-31: Non-member borrowers support
-- ==============================================================================
-- Allows treasurers to register and track external (non-member) borrowers inside
-- a group without counting them as cooperative shareholders or co-makers.
-- Safe to run more than once.
-- ==============================================================================

begin;

alter table public.profiles
  add column if not exists is_non_member boolean not null default false;

-- Keep external non-member borrowers out of the member co-maker directory.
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
     and coalesce(p.is_non_member, false) = false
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

revoke all on function public.get_member_directory() from anon, public;
grant execute on function public.get_member_directory() to authenticated, service_role;

commit;
