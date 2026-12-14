-- GENERATED from supabase/pgtap/src/02_likes_matches.sql by supabase/pgtap/build.mjs. Edit the source, not this file.
-- likes, matches and conversations
begin;
select plan(10);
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
select results_eq($$ select count(*)::int from public.matches $$, $$ values (1) $$, 'a returned like made one match for A');
select results_eq($$ select count(*)::int from public.conversation_members $$, $$ values (2) $$, 'A sees both members of her conversation');
select results_eq($$ select count(*)::int from public.likes $$, $$ values (1) $$, 'A sees only the like she gave, not who liked her');
select throws_ok($$ insert into public.likes (liker_id, likee_id) values ('aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001') $$,
  '42501', null, 'A cannot like on someone else''s behalf');

reset role; select pg_temp.as_user('3');
select is_empty($$ select 1 from public.matches $$, 'stranger C sees no matches');
select is_empty($$ select 1 from public.conversations $$, 'stranger C sees no conversations');
select is_empty($$ select 1 from public.conversation_members $$, 'stranger C cannot list who talks to whom');
select throws_ok($$ insert into public.conversation_members (conversation_id, user_id) select conv, 'aaaaaaaa-0000-4000-8000-000000000003' from ctx $$,
  '42501', null, 'stranger C cannot join A and B''s conversation');

select lives_ok($$ insert into public.blocks (blocker_id, blocked_id) values ('aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000002') $$, 'C blocks B');
reset role; select pg_temp.as_user('2');
select throws_ok($$ insert into public.likes (liker_id, likee_id) values ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000003') $$,
  '42501', null, 'B cannot like C after C blocked B');

select * from finish();
rollback;
