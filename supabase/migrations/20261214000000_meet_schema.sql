-- Meet: a small social app with no money features.
-- Principles (from KNOWLEDGE/backend 03, 08, 20, 25):
--   * every public table has RLS on, one policy per operation, `to authenticated` named;
--   * least privilege: grants are revoked first, then given per table and per column;
--   * security-definer helpers live in the unexposed `private` schema with search_path = '';
--   * a block is enforced by the database, both ways, on every read and write;
--   * the database is the source of truth for chat; Realtime only signals "something new".

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ======================================================================
-- Tables
-- ======================================================================

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 2 and 40),
  -- data minimisation: we store the birth YEAR only, never a full date
  birth_year    smallint not null check (birth_year between 1900 and 2100),
  city          text not null check (char_length(city) between 2 and 60),
  bio           text not null default '' check (char_length(bio) <= 500),
  -- a photo must live in the owner's own folder: "<owner uuid>/<file uuid>.<ext>"
  photo_path    text check (
                  photo_path is null
                  or (photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
                      and split_part(photo_path, '/', 1) = id::text)),
  status        text not null default 'active' check (status in ('active', 'banned')),
  terms_version text not null check (char_length(terms_version) between 1 and 20),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index profiles_discover_idx on public.profiles (lower(city), birth_year) where status = 'active';

create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);

create table public.likes (
  liker_id   uuid not null references public.profiles (id) on delete cascade,
  likee_id   uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (liker_id, likee_id),
  check (liker_id <> likee_id)
);
create index likes_likee_idx on public.likes (likee_id);

create table public.conversations (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.conversation_members (
  conversation_id      uuid not null references public.conversations (id) on delete cascade,
  user_id              uuid not null references public.profiles (id) on delete cascade,
  last_read_message_id bigint,
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on public.conversation_members (user_id);

create table public.matches (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references public.profiles (id) on delete cascade,
  user_b          uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null unique references public.conversations (id) on delete cascade,
  created_at      timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);
create index matches_user_b_idx on public.matches (user_b);

create table public.messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references public.profiles (id) on delete cascade,
  client_id       uuid not null,            -- idempotency: a retried send hits the unique key
  body            text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at      timestamptz not null default now(),
  unique (sender_id, client_id)
);
create index messages_conversation_idx on public.messages (conversation_id, id desc);

create table public.reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid not null references public.profiles (id) on delete cascade,
  target_user_id  uuid not null references public.profiles (id) on delete cascade,
  message_id      bigint references public.messages (id) on delete set null,
  reason          text not null check (reason in ('spam', 'harassment', 'fake', 'underage', 'other')),
  details         text not null default '' check (char_length(details) <= 1000),
  snapshot        jsonb not null default '{}'::jsonb,   -- filled by a trigger, never by the client
  priority        smallint not null default 2,           -- 0 = child safety / threats
  status          text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  decision        text check (decision in ('none', 'warn', 'remove_photo', 'ban')),
  decision_reason text,
  reviewed_by     uuid references auth.users (id),
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  check (reporter_id <> target_user_id),
  -- a CHECK passes on NULL, so every closed report must name all four fields explicitly
  check (status = 'open'
         or (decision is not null and decision_reason is not null
             and reviewed_by is not null and reviewed_at is not null))
);
create index reports_queue_idx on public.reports (status, priority, created_at);
create index reports_target_idx on public.reports (target_user_id);
create index reports_reporter_idx on public.reports (reporter_id);
create index reports_message_idx on public.reports (message_id);

create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid not null,
  action      text not null,
  target_type text not null,
  target_id   text not null,
  before      jsonb,
  after       jsonb,
  at          timestamptz not null default now()
);
create index audit_log_at_idx on public.audit_log (at desc);

-- ======================================================================
-- Helpers (security definer, unexposed schema, empty search_path)
-- ======================================================================

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
$$;

create function private.is_active(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = u and p.status = 'active')
$$;

-- true when either user has blocked the other
create function private.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks bl
    where (bl.blocker_id = a and bl.blocked_id = b)
       or (bl.blocker_id = b and bl.blocked_id = a))
$$;

create function private.is_member(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversation_members m
    where m.conversation_id = c and m.user_id = (select auth.uid()))
$$;

-- the current user may read and write in conversation c:
-- a member, and nobody in the conversation has blocked anybody else in it
create function private.can_chat(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(c)
     and not exists (
       select 1 from public.conversation_members m
       where m.conversation_id = c and m.user_id <> (select auth.uid())
         and private.blocked_between((select auth.uid()), m.user_id))
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

-- ======================================================================
-- Triggers
-- ======================================================================

-- 18+ only. now() is not immutable, so this lives in a trigger, not a CHECK.
create function private.profiles_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if extract(year from now())::int - new.birth_year < 18 then
    raise exception 'members must be 18 or older' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_before_write before insert or update on public.profiles
  for each row execute function private.profiles_before_write();

-- a like that is returned becomes a match with its own conversation
create function private.likes_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  conv uuid;
  a uuid := least(new.liker_id, new.likee_id);
  b uuid := greatest(new.liker_id, new.likee_id);
begin
  if exists (select 1 from public.likes l where l.liker_id = new.likee_id and l.likee_id = new.liker_id)
     and not exists (select 1 from public.matches m where m.user_a = a and m.user_b = b) then
    insert into public.conversations default values returning id into conv;
    insert into public.conversation_members (conversation_id, user_id) values (conv, a), (conv, b);
    insert into public.matches (user_a, user_b, conversation_id) values (a, b, conv);
  end if;
  return null;
end $$;
create trigger likes_after_insert after insert on public.likes
  for each row execute function private.likes_after_insert();

-- spam brake: at most 20 messages a minute per sender (shared state lives in the DB, not in function memory)
create function private.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.messages m
      where m.sender_id = new.sender_id and m.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'rate limit: too many messages' using errcode = 'P0001';
  end if;
  new.body := btrim(new.body);
  return new;
end $$;
create trigger messages_before_insert before insert on public.messages
  for each row execute function private.messages_before_insert();

-- tell subscribers "something new" on a private topic. The row is already the truth;
-- a failed broadcast must never fail the send.
create function private.messages_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform realtime.send(
      jsonb_build_object('id', new.id, 'conversation_id', new.conversation_id),
      'message',
      'conversation:' || new.conversation_id::text,
      true);
  exception when others then
    null;
  end;
  return null;
end $$;
create trigger messages_after_insert after insert on public.messages
  for each row execute function private.messages_after_insert();

-- a report carries a snapshot taken by the database (the content may be edited or deleted later)
create function private.reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  msg record;
  prof record;
begin
  select p.display_name, p.city, p.bio, p.photo_path into prof
    from public.profiles p where p.id = new.target_user_id;
  if new.message_id is not null then
    select m.body, m.sender_id, m.conversation_id, m.created_at into msg
      from public.messages m where m.id = new.message_id;
    if not found or msg.sender_id <> new.target_user_id or not exists (
        select 1 from public.conversation_members cm
        where cm.conversation_id = msg.conversation_id and cm.user_id = new.reporter_id) then
      raise exception 'you can only report a message sent to you by that user' using errcode = '42501';
    end if;
  end if;
  new.snapshot := jsonb_build_object(
    'profile', to_jsonb(prof),
    'message', case when new.message_id is null then null
               else jsonb_build_object('body', msg.body, 'sent_at', msg.created_at) end);
  new.priority := case when new.reason = 'underage' then 0 when new.reason = 'harassment' then 1 else 2 end;
  return new;
end $$;
create trigger reports_before_insert before insert on public.reports
  for each row execute function private.reports_before_insert();

revoke all on all functions in schema private from public;
grant execute on function private.is_admin(), private.is_active(uuid), private.blocked_between(uuid, uuid),
  private.is_member(uuid), private.can_chat(uuid) to authenticated;

-- ======================================================================
-- RPCs the app calls
-- ======================================================================

-- "am I an admin?" for the UI. Invoker rights; the definer helper does the lookup.
create function public.am_i_admin() returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.is_admin()
$$;

-- one atomic moderation decision: close the report, act on the user, write the audit log.
-- security definer because users must not be able to change profiles.status themselves;
-- the admin check is the first statement.
create function public.moderate(p_report_id uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.reports;
  before_profile jsonb;
begin
  if me is null or not private.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_decision not in ('none', 'warn', 'remove_photo', 'ban') then
    raise exception 'unknown decision %', p_decision using errcode = '22023';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;

  select * into r from public.reports where id = p_report_id for update;
  if not found then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status <> 'open' then raise exception 'report already decided' using errcode = '22023'; end if;

  update public.reports
     set status = case when p_decision = 'none' then 'dismissed' else 'actioned' end,
         decision = p_decision, decision_reason = btrim(p_reason),
         reviewed_by = me, reviewed_at = now()
   where id = r.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, before, after)
  values (me, 'report.' || p_decision, 'report', r.id::text,
          jsonb_build_object('status', r.status),
          jsonb_build_object('status', case when p_decision = 'none' then 'dismissed' else 'actioned' end,
                             'reason', btrim(p_reason)));

  if p_decision in ('ban', 'remove_photo') then
    select to_jsonb(p) - 'bio' into before_profile from public.profiles p where p.id = r.target_user_id;
    if p_decision = 'ban' then
      update public.profiles set status = 'banned' where id = r.target_user_id;
    else
      update public.profiles set photo_path = null where id = r.target_user_id;
    end if;
    insert into public.audit_log (actor_id, action, target_type, target_id, before, after)
    select me, 'profile.' || p_decision, 'profile', r.target_user_id::text, before_profile,
           to_jsonb(p) - 'bio' from public.profiles p where p.id = r.target_user_id;
  end if;
end $$;

revoke all on function public.am_i_admin(), public.moderate(uuid, text, text) from public, anon;
grant execute on function public.am_i_admin(), public.moderate(uuid, text, text) to authenticated;

-- ======================================================================
-- Privileges: revoke everything, then grant the minimum per table and column
-- ======================================================================

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.profiles to authenticated;
grant insert (id, display_name, birth_year, city, bio, photo_path, terms_version) on public.profiles to authenticated;
grant update (display_name, birth_year, city, bio, photo_path) on public.profiles to authenticated;

grant select, insert, delete on public.blocks to authenticated;
grant select, insert, delete on public.likes to authenticated;
grant select on public.conversations, public.conversation_members, public.matches to authenticated;
grant select on public.messages to authenticated;
grant insert (conversation_id, sender_id, client_id, body) on public.messages to authenticated;
grant select on public.reports to authenticated;
grant insert (reporter_id, target_user_id, message_id, reason, details) on public.reports to authenticated;
grant select on public.audit_log to authenticated;
-- admins: no grants at all; only the definer helper reads it

-- ======================================================================
-- Row Level Security
-- ======================================================================

alter table public.profiles             enable row level security;
alter table public.admins               enable row level security;
alter table public.blocks               enable row level security;
alter table public.likes                enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.matches              enable row level security;
alter table public.messages             enable row level security;
alter table public.reports              enable row level security;
alter table public.audit_log            enable row level security;

-- profiles: yourself always; admins all; others only when active and no block either way
create policy "profiles: read visible" on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or (select private.is_admin())
         or (status = 'active' and not private.blocked_between((select auth.uid()), id)));
create policy "profiles: create own" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy "profiles: edit own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- blocks: only your own, and you can see only the blocks you made
create policy "blocks: read own" on public.blocks for select to authenticated
  using (blocker_id = (select auth.uid()));
create policy "blocks: create own" on public.blocks for insert to authenticated
  with check (blocker_id = (select auth.uid()));
create policy "blocks: remove own" on public.blocks for delete to authenticated
  using (blocker_id = (select auth.uid()));

-- likes: you see the likes you gave (not who liked you); you can like an active, unblocked person
create policy "likes: read own" on public.likes for select to authenticated
  using (liker_id = (select auth.uid()));
create policy "likes: create own" on public.likes for insert to authenticated
  with check (liker_id = (select auth.uid())
              and private.is_active((select auth.uid()))
              and private.is_active(likee_id)
              and not private.blocked_between((select auth.uid()), likee_id));
create policy "likes: remove own" on public.likes for delete to authenticated
  using (liker_id = (select auth.uid()));

-- conversations, members, matches: members only, and gone while a block stands
create policy "conversations: members" on public.conversations for select to authenticated
  using (private.can_chat(id));
create policy "conversation_members: co-members" on public.conversation_members for select to authenticated
  using (private.can_chat(conversation_id));
create policy "matches: own and unblocked" on public.matches for select to authenticated
  using ((select auth.uid()) in (user_a, user_b) and not private.blocked_between(user_a, user_b));

-- messages: read and send only in a conversation you can chat in; sends as yourself, while active
create policy "messages: read in my chats" on public.messages for select to authenticated
  using (private.can_chat(conversation_id));
create policy "messages: send as myself" on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid())
              and private.is_active((select auth.uid()))
              and private.can_chat(conversation_id));

-- reports: file as yourself, read your own; admins read all (decisions go through moderate())
create policy "reports: file as myself" on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));
create policy "reports: read own or admin" on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select private.is_admin()));

-- audit log: admins read; nobody writes except moderate()
create policy "audit_log: admins read" on public.audit_log for select to authenticated
  using ((select private.is_admin()));

-- ======================================================================
-- Storage: private avatars bucket, own-folder uploads, visibility follows the profile rules
-- ======================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars'
              and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: read visible" on storage.objects for select to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = (select auth.uid())::text
              or (select private.is_admin())
              or exists (select 1 from public.profiles p
                         where p.id::text = (storage.foldername(name))[1]
                           and p.status = 'active'
                           and not private.blocked_between((select auth.uid()), p.id))));
create policy "avatars: delete own or admin" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())));

-- ======================================================================
-- Realtime: receive broadcasts only on topics of conversations you can chat in
-- ======================================================================

create policy "realtime: receive my conversations" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast'
         and realtime.topic() like 'conversation:%'
         and private.can_chat(substring(realtime.topic() from 14)::uuid));
