-- likes, matches and conversations
begin;
select plan(10);
-- @fixture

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
