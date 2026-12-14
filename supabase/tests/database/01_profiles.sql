-- GENERATED from supabase/pgtap/src/01_profiles.sql by supabase/pgtap/build.mjs. Edit the source, not this file.
-- profiles as owner (A), match (B), stranger (C), admin (D) and visitor (anon)
begin;
select plan(13);
-- shared fixture (pasted into every test file by tests/build.mjs; the files stay plain SQL for `supabase test db`)
-- A = owner, B = A's match, C = stranger, D = admin. Runs as postgres, inside the test transaction.
insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'b@test.local', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'c@test.local', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'd@test.local', 'authenticated', 'authenticated');
insert into public.profiles (id, display_name, birth_year, city, terms_version) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Ani',    1996, 'Yerevan', 'v1'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Boris',  1994, 'Yerevan', 'v1'),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'Chris',  1990, 'Yerevan', 'v1'),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'Dana',   1988, 'Gyumri',  'v1');
insert into public.admins (user_id) values ('aaaaaaaa-0000-4000-8000-000000000004');
insert into public.likes (liker_id, likee_id) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001');
create temp table ctx on commit drop as
  select m.conversation_id as conv from public.matches m;
grant select on ctx to public;
insert into public.messages (conversation_id, sender_id, client_id, body)
  select conv, 'aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid(), 'hello Boris' from ctx;
create function pg_temp.as_user(u text) returns void language plpgsql as $f$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'aaaaaaaa-0000-4000-8000-00000000000' || u, 'role', 'authenticated')::text, true);
end $f$;
grant execute on function pg_temp.as_user(text) to public;
-- usage: reset role; select pg_temp.as_user('1');   (1=A 2=B 3=C 4=D)
--        reset role; set local role anon;          (visitor)

reset role; select pg_temp.as_user('1');
select results_eq($$ select count(*)::int from public.profiles $$, $$ values (4) $$,
  'A sees every active profile (discovery)');
select lives_ok($$ update public.profiles set bio = 'hacked' where id = 'aaaaaaaa-0000-4000-8000-000000000002' $$,
  'A''s update of B''s profile runs...');
select results_eq($$ select bio from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000002' $$,
  $$ values (''::text) $$, '...but changes nothing (RLS filtered the row out)');
select lives_ok($$ update public.profiles set bio = 'Coffee and hikes' where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  'A edits her own profile');
select throws_ok($$ update public.profiles set status = 'active' where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  '42501', null, 'A cannot touch her own status column (no column grant, so no self-unban)');
select throws_ok($$ update public.profiles set id = 'aaaaaaaa-0000-4000-8000-000000000003' where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  '42501', null, 'A cannot change her id');
select throws_ok($$ update public.profiles set photo_path = 'aaaaaaaa-0000-4000-8000-000000000002/aaaaaaaa-0000-4000-8000-0000000000ff.jpg' where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  '23514', null, 'A cannot point her photo at another user''s folder');
select throws_ok($$ update public.profiles set birth_year = extract(year from now())::int - 17 where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  '23514', null, 'under-18 is refused by the database');

reset role;
insert into auth.users (id, email, aud, role) values ('aaaaaaaa-0000-4000-8000-000000000005', 'e@test.local', 'authenticated', 'authenticated');
select pg_temp.as_user('3');
select throws_ok($$ insert into public.profiles (id, display_name, birth_year, city, terms_version)
                    values ('aaaaaaaa-0000-4000-8000-000000000005', 'Fake', 1990, 'Yerevan', 'v1') $$,
  '42501', null, 'C cannot create a profile for someone else');

-- C blocks A: both sides lose each other
select lives_ok($$ insert into public.blocks (blocker_id, blocked_id) values ('aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001') $$,
  'C blocks A');
select is_empty($$ select 1 from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  'the blocker no longer sees A');
reset role; select pg_temp.as_user('1');
select is_empty($$ select 1 from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000003' $$,
  'A no longer sees C either (block works both ways)');

reset role; set local role anon;
select throws_ok($$ select 1 from public.profiles $$, '42501', null, 'a visitor has no access to profiles at all');

select * from finish();
rollback;
