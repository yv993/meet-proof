-- GENERATED from supabase/pgtap/src/00_structure.sql by supabase/pgtap/build.mjs. Edit the source, not this file.
-- Structural guards: they fail the moment someone adds a table or policy the wrong way.
begin;
select plan(11);

select is_empty($$
  select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'every public table has RLS on');

select is_empty($$
  select policyname from pg_policies
  where schemaname in ('public', 'storage', 'realtime')
    and (coalesce(qual, '') ~ 'user_metadata' or coalesce(with_check, '') ~ 'user_metadata') $$,
  'no policy reads user_metadata (users can edit it)');

select is_empty($$
  select policyname from pg_policies where schemaname = 'public' and cmd = 'UPDATE' and with_check is null $$,
  'every UPDATE policy has an explicit WITH CHECK');

select is_empty($$
  select policyname from pg_policies where schemaname = 'public' and 'public' = any(roles) $$,
  'no public-schema policy is written TO public (that includes visitors)');

select is_empty($$
  select table_name, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon' $$,
  'visitors (anon) hold no privilege on any public table');

select is_empty($$
  select privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'audit_log' and grantee = 'authenticated'
    and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE') $$,
  'audit_log is append-only for app users (no insert/update/delete/truncate; TRUNCATE ignores RLS)');

select is_empty($$
  select privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'admins' and grantee in ('anon', 'authenticated') $$,
  'the admins table is invisible to app users');

select is(
  (select array_agg(p.proname::text) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef),
  array['moderate'],
  'the only security definer function in public is moderate() (it checks is_admin first)');

select is_empty($$
  select p.proname from pg_proc p
  where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and p.prosecdef and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'every security definer function pins search_path to empty');

select is_empty($$
  select p.proname from pg_proc p
  where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') $$,
  'visitors cannot execute any public function');

select results_eq($$
  select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars' $$,
  $$ values (false, 2097152::bigint, array['image/jpeg', 'image/png', 'image/webp']) $$,
  'avatars bucket is private, 2 MB, images only');

select * from finish();
rollback;
