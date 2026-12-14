-- GENERATED from supabase/pgtap/src/04_reports_admin.sql by supabase/pgtap/build.mjs. Edit the source, not this file.
-- reports (snapshot by the database), the moderation queue, moderate() and the append-only audit log
begin;
select plan(15);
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

reset role; select pg_temp.as_user('2');
select lives_ok($$ insert into public.reports (reporter_id, target_user_id, message_id, reason, details)
                   select 'aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', m.id, 'harassment', 'rude'
                   from public.messages m $$, 'B reports A''s message');
select results_eq($$ select snapshot->'message'->>'body', priority::int, status from public.reports $$,
  $$ values ('hello Boris'::text, 1, 'open'::text) $$, 'the database stored a snapshot of the message and set the priority');
select throws_ok($$ insert into public.reports (reporter_id, target_user_id, reason, status)
                    values ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'spam', 'dismissed') $$,
  '42501', null, 'a reporter cannot set the status of their report');
select throws_ok($$ insert into public.reports (reporter_id, target_user_id, reason)
                    values ('aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'spam') $$,
  '42501', null, 'B cannot file a report in C''s name');
select throws_ok($$ select public.moderate((select id from public.reports limit 1), 'ban', 'because I can') $$,
  '42501', 'admins only', 'a normal user cannot call moderate()');

reset role;
create temp table msg on commit drop as select min(id) as id from public.messages;
grant select on msg to public;
select pg_temp.as_user('3');
select throws_ok($$ insert into public.reports (reporter_id, target_user_id, message_id, reason)
                    select 'aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', id, 'spam' from msg $$,
  '42501', null, 'C cannot report a message from a chat C is not in, even by guessing its id');
select is_empty($$ select 1 from public.reports $$, 'C cannot read B''s report');
select is_empty($$ select 1 from public.audit_log $$, 'C cannot read the audit log');

reset role; select pg_temp.as_user('4');
select results_eq($$ select count(*)::int from public.reports where status = 'open' $$, $$ values (1) $$, 'the admin sees the open report');
select is_empty($$ select 1 from public.messages $$, 'the admin does NOT read private chats; only the reported snapshot');
select lives_ok($$ select public.moderate((select id from public.reports limit 1), 'ban', 'harassment confirmed') $$, 'the admin bans A');
select results_eq($$ select status from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  $$ values ('banned'::text) $$, 'A is banned');
select results_eq($$ select action from public.audit_log order by id $$,
  $$ values ('report.ban'::text), ('profile.ban'::text) $$, 'both steps are in the audit log');
select throws_ok($$ select public.moderate((select id from public.reports limit 1), 'none', 'second look') $$,
  '22023', 'report already decided', 'a decided report cannot be decided again silently');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'even the admin cannot delete audit entries');

select * from finish();
rollback;
