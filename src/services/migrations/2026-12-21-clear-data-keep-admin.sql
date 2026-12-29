-- Clear Huluga data (keep super admin only)
-- Run in Supabase SQL Editor. Review before running.
begin;

create schema if not exists _backup_clear_20261221;

-- Backups
create table if not exists _backup_clear_20261221.profiles as table public.profiles;
create table if not exists _backup_clear_20261221.groups as table public.groups;
create table if not exists _backup_clear_20261221.group_invites as table public.group_invites;
create table if not exists _backup_clear_20261221.fund_entries as table public.fund_entries;
create table if not exists _backup_clear_20261221.share_requests as table public.share_requests;
create table if not exists _backup_clear_20261221.loan_applications as table public.loan_applications;
create table if not exists _backup_clear_20261221.loans as table public.loans;
create table if not exists _backup_clear_20261221.loan_payments as table public.loan_payments;
create table if not exists _backup_clear_20261221.announcements as table public.announcements;
create table if not exists _backup_clear_20261221.app_settings as table public.app_settings;

-- Financial/operational data
delete from public.loan_payments;
delete from public.loans;
delete from public.loan_applications;
delete from public.share_requests;
delete from public.fund_entries;
delete from public.announcements;
delete from public.group_invites;

-- Remove members and treasurers (keep super admin profile only, if it exists).
-- Profiles may not store email (auth.users does), so match the super admin by
-- auth user id as well as by profile email.
delete from public.profiles p
where lower(coalesce(p.email, '')) <> 'nftxpecialist@gmail.com'
  and not exists (
    select 1 from auth.users u
    where u.id = p.id
      and lower(coalesce(u.email, '')) = 'nftxpecialist@gmail.com'
  );

-- Optional: remove groups too? (kept by default; uncomment to remove non-default groups)
-- delete from public.groups where id <> '00000000-0000-0000-0000-000000000001';

commit;
