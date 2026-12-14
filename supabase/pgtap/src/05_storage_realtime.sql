-- storage (avatars) and realtime (private conversation topics) follow the same people rules
begin;
select plan(12);
-- @fixture

reset role; select pg_temp.as_user('1');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id)
                   values ('avatars', 'aaaaaaaa-0000-4000-8000-000000000001/aaaaaaaa-0000-4000-8000-0000000000f1.jpg', 'aaaaaaaa-0000-4000-8000-000000000001') $$,
  'A uploads into her own folder');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id)
                    values ('avatars', 'aaaaaaaa-0000-4000-8000-000000000002/aaaaaaaa-0000-4000-8000-0000000000f2.jpg', 'aaaaaaaa-0000-4000-8000-000000000001') $$,
  '42501', null, 'A cannot upload into B''s folder');

reset role; select pg_temp.as_user('2');
select results_eq($$ select count(*)::int from storage.objects where bucket_id = 'avatars' $$, $$ values (1) $$,
  'B can see A''s photo (A is active and nobody blocked anybody)');
select results_eq($$ select count(*)::int from storage.objects where bucket_id = 'avatars' and name like 'aaaaaaaa-0000-4000-8000-000000000001/%' and true $$,
  $$ values (1) $$, 'so B can ask for a signed URL to it');

reset role; select pg_temp.as_user('3');
select lives_ok($$ insert into public.blocks (blocker_id, blocked_id) values ('aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001') $$, 'C blocks A');
select is_empty($$ select 1 from storage.objects where bucket_id = 'avatars' $$, 'after the block C cannot see A''s photo');

reset role; set local role anon;
select is_empty($$ select 1 from storage.objects where bucket_id = 'avatars' $$, 'a visitor sees no photos');

-- realtime: sending the fixture's message wrote ONE private broadcast on conversation:<A-B>
reset role;
select results_eq($$ select count(*)::int from realtime.messages m, ctx
                     where m.topic = 'conversation:' || ctx.conv and m.private and m.event = 'message' $$,
  $$ values (1) $$, 'the send trigger broadcast a private "something new" signal');
select pg_temp.as_user('1');
select set_config('realtime.topic', 'conversation:' || conv, true) from ctx;
select results_eq($$ select count(*)::int from realtime.messages $$, $$ values (1) $$, 'A may receive her conversation''s broadcasts');
reset role; select pg_temp.as_user('3');
select results_eq($$ select count(*)::int from realtime.messages $$, $$ values (0) $$, 'stranger C may not join that topic');
reset role; select pg_temp.as_user('2');
select results_eq($$ select count(*)::int from realtime.messages $$, $$ values (1) $$, 'B may receive it');
reset role;
insert into public.blocks (blocker_id, blocked_id) values ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001');
select pg_temp.as_user('1');
select results_eq($$ select count(*)::int from realtime.messages $$, $$ values (0) $$, 'after B blocks A, A stops receiving on that topic');

select * from finish();
rollback;
