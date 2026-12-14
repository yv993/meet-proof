-- chat: members only, sender is yourself, a block removes the chat for both, bans and rate limits hold
begin;
select plan(15);
-- @fixture

reset role; select pg_temp.as_user('2');
select results_eq($$ select body from public.messages $$, $$ values ('hello Boris'::text) $$, 'B reads the message A sent him');
select lives_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                   select conv, 'aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000001', 'hi Ani' from ctx $$, 'B replies');
select throws_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                    select conv, 'aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000001', 'hi Ani' from ctx $$,
  '23505', null, 'a retried send with the same client id is not stored twice');
select throws_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                    select conv, 'aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid(), 'I am Ani' from ctx $$,
  '42501', null, 'B cannot send as A');
select throws_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                    select conv, 'aaaaaaaa-0000-4000-8000-000000000002', gen_random_uuid(), '   ' from ctx $$,
  '23514', null, 'an empty message is refused');

reset role; select pg_temp.as_user('3');
select is_empty($$ select 1 from public.messages $$, 'stranger C reads no messages');
select throws_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                    select conv, 'aaaaaaaa-0000-4000-8000-000000000003', gen_random_uuid(), 'spam' from ctx $$,
  '42501', null, 'stranger C cannot post into their conversation');

reset role; set local role anon;
select throws_ok($$ select 1 from public.messages $$, '42501', null, 'a visitor cannot read messages');

-- B blocks A: the chat disappears for both, and nobody can write into it
reset role; select pg_temp.as_user('2');
select lives_ok($$ insert into public.blocks (blocker_id, blocked_id) values ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001') $$, 'B blocks A');
select is_empty($$ select 1 from public.messages union all select 1 from public.matches $$, 'after the block B sees no messages and no match');
reset role; select pg_temp.as_user('1');
select is_empty($$ select 1 from public.messages union all select 1 from public.matches union all select 1 from public.conversations $$,
  'after the block A sees no messages, match or conversation');
select throws_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                    select conv, 'aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid(), 'are you there?' from ctx $$,
  '42501', null, 'A cannot write to B after B blocked her');

-- a banned user cannot send (unblock first so only the ban stands in the way)
reset role;
delete from public.blocks;
update public.profiles set status = 'banned' where id = 'aaaaaaaa-0000-4000-8000-000000000002';
select pg_temp.as_user('2');
select throws_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                    select conv, 'aaaaaaaa-0000-4000-8000-000000000002', gen_random_uuid(), 'still here' from ctx $$,
  '42501', null, 'a banned user cannot send');

-- rate limit: 20 a minute
reset role; select pg_temp.as_user('1');
select lives_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                   select conv, 'aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid(), 'msg ' || g from ctx, generate_series(1, 19) g $$,
  'A (still active, nobody blocked now) sends 19 more: 20 in the last minute');
select throws_ok($$ insert into public.messages (conversation_id, sender_id, client_id, body)
                    select conv, 'aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid(), 'one too many' from ctx $$,
  'P0001', 'rate limit: too many messages', 'the 21st message within a minute is refused');

select * from finish();
rollback;
