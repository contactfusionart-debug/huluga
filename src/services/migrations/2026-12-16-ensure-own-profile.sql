-- Huluga: give a signed-in account its member profile back when it is missing.
-- Paste the whole file into Supabase > SQL Editor and press Run.
-- Safe to run more than once. It never changes an existing profile.
--
-- handle_new_user() only runs the first time a login is created. If the profile
-- row is removed later, the login still works but every member action fails with
-- "Member profile not found." The app calls this function when that happens.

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
    return v_profile;
  end if;

  select email, coalesce(raw_user_meta_data, '{}'::jsonb)
  into v_email, v_meta
  from auth.users where id = v_uid;
  if not found then
    raise exception 'This login no longer exists. Please sign in again.';
  end if;

  v_username := coalesce(
    nullif(trim(v_meta->>'username'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'user_' || substr(v_uid::text, 1, 8)
  );
  -- Never take over another member's profile because the names happen to match.
  if exists (select 1 from public.profiles where lower(username) = lower(v_username)) then
    v_username := v_username || '_' || substr(v_uid::text, 1, 8);
  end if;

  -- Always a plain member: this function must never hand out treasurer access.
  insert into public.profiles (id, username, full_name, role, avatar_url, joined_date, status)
  values (
    v_uid,
    v_username,
    coalesce(
      nullif(trim(v_meta->>'full_name'), ''),
      nullif(trim(v_meta->>'name'), ''),
      v_username
    ),
    'member',
    v_meta->>'avatar_url',
    (now() at time zone 'Asia/Manila')::date,
    'active'
  )
  on conflict (id) do nothing;

  select * into v_profile from public.profiles where id = v_uid;
  return v_profile;
end;
$$;

revoke all on function public.ensure_my_profile() from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;
