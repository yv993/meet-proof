# Meet: a small social app where the database decides who sees what

**Case study · Next.js 16 · Supabase (Postgres RLS, Auth, Storage, Realtime) · TypeScript strict · zod · Zustand · pgTAP · Vitest · Playwright · GitHub Actions**

People sign up, make a profile with a photo, find others in their city, like each other, and chat when the like is returned.
Anyone can be **reported** (with a snapshot the database takes) or **blocked**, and a **moderator** works a queue
where every decision needs a reason and lands in an append-only audit log.

The point of the project is not the features. It is the proof that **the rules hold even when the UI is bypassed**:
every rule lives in Postgres row-level security, and the tests attack it through the real API as different people.

> **Live demo: https://meet-proof.vercel.app** · sign in as **demo.ana@example.com** or **demo.ben@example.com**,
> password `meet-demo-2026` (shared demo accounts: Ana and Ben are already matched and have a chat), or sign up with
> any email. Hosted on Vercel (Dublin) + Supabase free tier (Ireland); a free project sleeps after 7 quiet days.

> 62-second film: [`film/meet-proof.mp4`](film/meet-proof.mp4): Ani and Boris in two browsers, the moderator in a third, all driven by the Playwright suite.

---

## Proof at a glance

| What | Result | Command |
|---|---|---|
| Row-level security, tested in SQL as owner, match, stranger, admin and visitor | **76 / 76 pgTAP tests** in 6 files | `npm run db:test` |
| The RLS tests really bite: 5 realistic bugs planted one at a time | **5 / 5 caught**, green again after reset | `npm run prove:mutations` |
| Two real users in two browsers, plus raw-API attacks between the UI steps | **9 / 9 Playwright steps** | `npm run test:e2e` |
| Validation, EXIF detection, age rules | **14 / 14 Vitest tests** | `npm run test:unit` |
| Types generated from the database, used to the screen; CI fails if they drift | `tsc --strict` + `noUncheckedIndexedAccess`, 0 errors | `npm run typecheck` |
| No secret key in the shipped bundle (scans `.next`, not the source) | 293 files clean; a planted key is caught | `node scripts/scan-build-secrets.mjs` |
| CI: `.github/workflows/ci.yml` on GitHub Actions (ubuntu-latest, fresh database) | **green**: pgTAP 76/76 and Playwright 9/9 in the logs; one flaky run (#2) was fixed in `12f6221`, see the CI section | push to `main` |

## What the app does, and what it deliberately does not

- Email sign-up and sign-in (Supabase Auth, cookies via `@supabase/ssr`, session refreshed in **one** place: `proxy.ts`).
- Profile: name, **birth year only** (not a date), **city only** (no coordinates), bio, one photo.
- Discovery by city and age range; like; a returned like becomes a **match** with its own conversation (a database trigger).
- Chat between matches: the **database is the source of truth**; Realtime only says "something new".
- **Block** (both ways, everywhere: discovery, matches, chat, photos, realtime) and **report** (person or a single message).
- **Moderation queue** for admins: snapshot of what was reported, decision + reason, append-only **audit log**.
- **No money features.** A wallet, tips or payouts between users would need a licence or a licensed partner,
  so they are out of scope on purpose.

## Architecture

```
 Browser ──► Next.js 16 (App Router)                        ──►  Supabase
             proxy.ts           refresh session (getClaims)        Auth (GoTrue)
             Server Components  read as the signed-in user ──────► PostgREST ─┐
             Server Actions     zod-validate, then write    ──────►           │  Postgres 17
             Route Handlers     /api/photo-uploads, /api/me/photo             │  RLS on every table
 Browser ─── signed upload URL ─────────────────────────────────► Storage ────┤  private.* helpers
 Browser ◄── private broadcast "conversation:<id>" ◄──────────── Realtime ◄───┘  trigger realtime.send()
```

**The app holds no secret key at all.** It only knows the URL and the publishable key, and every read and write runs
as the signed-in user, so RLS is never skipped. (`lib/env.ts` even refuses to start if a `sb_secret_` key is put in a
`NEXT_PUBLIC_` variable.) The secret key exists only in `.env.test.local`, for tests that create fixtures.

## How I proved the row-level security

**Three people and a visitor, in SQL.** Every pgTAP file builds the same small world inside a transaction that is rolled
back: A (owner), B (A's match), C (a stranger), D (an admin), and `anon` (not signed in). Each test switches role and
JWT claims, then tries the operation:

- **00 structure guards:** every public table has RLS; no policy reads `user_metadata` (users can edit it); every UPDATE
  policy has an explicit `WITH CHECK`; no policy is written `TO public`; `anon` holds no privilege on any table;
  `audit_log` has no insert/update/delete/**truncate** for users (TRUNCATE ignores RLS); `admins` is invisible; the only
  `security definer` function in `public` is `moderate()`; every definer function pins `search_path = ''`; visitors can
  execute no function; the avatars bucket is private, 2 MB, images only.
- **01 profiles:** discovery works; A cannot edit B (RLS filters the row: 0 rows); A cannot touch her own `status`
  column (no column grant, so no self-unban), her `id`, or point her photo into someone else's folder; under-18 is refused
  by a trigger; a block hides both people from each other.
- **02 likes and matches:** a returned like makes exactly one match; you see the likes you gave, not who liked you; the
  stranger sees no matches, no conversations, cannot list who talks to whom, cannot join; nobody can like someone who
  blocked them.
- **03 messages:** members read; the stranger reads nothing and cannot post; nobody sends as someone else; a retried send
  with the same client id is not stored twice; after a block the chat and the match vanish **for both** and writing is
  refused; a banned user cannot send; the 21st message in a minute is refused.
- **04 reports and admin:** the database writes the snapshot and the priority (the client cannot); a reporter cannot set
  the status or report in someone else's name, or report a message from a chat they are not in, even by guessing its id;
  a normal user cannot call `moderate()`; **the admin cannot read private chats**, only the reported snapshot; a ban
  writes two audit rows; a decided report cannot be silently re-decided; even the admin cannot delete audit entries.
- **05 storage and realtime:** own-folder uploads only; photos are visible only where the profile is; a visitor sees no
  photos; sending a message writes **one private broadcast**; only the two members may receive it, and after a block
  even they stop.

**Then I made sure the tests can fail.** `scripts/prove-tests-bite.mjs` plants one realistic bug at a time, runs the
suite, requires it to go red, and resets the database:

| Planted bug | Caught by (examples) |
|---|---|
| "Any signed-in user reads every message" (the bug class I found in a real client project) | stranger C reads no messages · after the block A and B see nothing · the admin does not read private chats |
| A block that only hides one direction | A no longer sees C either (block works both ways) |
| `grant truncate on audit_log` | audit_log is append-only for app users |
| RLS switched off on `likes` in a hurried migration | every public table has RLS on · A sees only the like she gave |
| An UPDATE policy without `WITH CHECK` | every UPDATE policy has an explicit WITH CHECK |

**Then the same attacks through the real HTTP API**, between the UI steps of the Playwright story: a stranger signed in
with supabase-js cannot read, post into, join, or upload into the match's chat and folder; a visitor gets `42501` on
profiles and messages; after the block, A's raw `insert` into the chat is refused and she cannot even get a signed link
to B's photo; after the ban, A cannot like, cannot un-ban herself, and cannot delete audit entries.

## The Playwright story (two browsers, one clock)

1. **A signs up and uploads a phone photo with GPS in it.** The browser re-encodes it through a canvas (EXIF gone), gets a
   one-time signed upload URL for her own folder, uploads straight to Storage, then asks the API to attach it. The test
   downloads the stored file and checks: a real JPEG, **no EXIF**.
2. **A script skips the browser step** and uploads the raw GPS photo: `PUT /api/me/photo` answers **422** (problem+json)
   and deletes the file. Someone else's path: **403**. No session: **401**.
3. **B signs up in a second browser**; an under-18 birth year is refused (zod in the form, a trigger in the database).
4. **A likes B, B likes A:** "It is a match!", and both see it in Matches.
5. **Live chat:** both chats show "live"; A sends, and the message appears in B's open chat **without a reload**, and back.
   (Both pages wait for the subscription first, so only the Realtime signal can deliver it.)
6. **Stranger and visitor attacks** through the raw API (see above).
7. **B reports A's message, ticks "also block", sends:** B's matches are empty; A's open chat says "This chat is not
   available"; B is gone from A's matches and discovery; A's raw writes are refused.
8. **A normal user opening `/admin` gets a 404** (the page does not even admit it exists).
9. **The moderator** sees the snapshot of the reported message, bans A with a reason; the report leaves the queue; the
   audit log shows `report.ban` and `profile.ban`; A's profile says she is suspended.

## Design decisions worth explaining in an interview

- **Blocks are enforced by Postgres, both ways.** Policies call `private.blocked_between(a, b)`, a `security definer`
  helper (the blocked person cannot read the blocker's row in `blocks`, so an invoker function could not check it). The
  helpers live in an **unexposed `private` schema** with `search_path = ''`, so they cannot be called through the API.
- **Least privilege, then RLS.** All table grants are revoked from `anon` and `authenticated`, then given back per table
  and **per column**: users can update `display_name, birth_year, city, bio, photo_path` and nothing else. That is what
  makes "cannot un-ban yourself" a database fact, not a UI choice.
- **One `security definer` RPC, on purpose:** `moderate()` must change `profiles.status`, which users have no right to.
  Its first statement is the admin check; closing the report, acting on the user and writing two audit rows happen in
  one transaction.
- **The audit log is append-only for real:** no insert/update/delete **and no TRUNCATE** for app roles, and only
  `moderate()` writes to it.
- **Reports carry a database-made snapshot.** A trigger copies the profile and the message at report time, checks that
  the reported message was really sent to the reporter by that user, and sets the priority (underage = 0). The client
  cannot forge any of it, and the moderator never needs to read the private chat.
- **Chat: the database is the truth, the socket only signals.** An `AFTER INSERT` trigger calls
  `realtime.send(..., private => true)` on topic `conversation:<id>`; a policy on `realtime.messages` lets only members
  without a block receive it. The client then reads new rows through RLS (`id > last_seen`). A broadcast failure never
  fails the send. Each message carries a **client id** (`unique (sender_id, client_id)`), so a retry cannot duplicate it.
- **Rate limit in the database** (20 messages a minute per sender), because function memory is not shared on serverless.
- **Photos:** private bucket, 2 MB, image types only, own-folder uploads by signed URL (never through a function body),
  EXIF stripped in the browser **and** checked on the server (magic bytes + EXIF parser for JPEG, PNG and WebP), shown
  through 5-minute signed URLs whose creation is checked by the same visibility rules.
- **Data minimisation:** birth year, not birth date; city, not coordinates; the moderator sees snapshots, not chats.
- **Auth on the server uses `getClaims()`** (verifies the token), never `getSession()` (trusts a forgeable cookie). Every
  Server Action and Route Handler checks the user inside itself; RLS checks again.
- **Types from the database to the screen:** `supabase gen types` → `lib/database.types.ts` → typed clients → typed pages.
  zod schemas in `lib/schemas.ts` are shared by the forms and the server. CI regenerates the types and fails on any diff.
- **Zustand only for UI state:** one store per open chat (optimistic "sending" bubbles keyed by client id, which message
  the report dialog is about), created inside the component, never a module-level global.

## Things that broke while building (and what they taught)

1. **Upsert vs column grants.** The profile save first used PostgREST `upsert`. It failed with `42501`: `INSERT ... ON
   CONFLICT DO UPDATE` needs UPDATE rights on **every column sent**, including `id` and `terms_version`, which users
   (correctly) do not have. Fix: insert once, then update only the editable columns.
2. **`revalidatePath` in a Server Action re-renders the page you are on.** Liking someone removed their card before
   "Liked." could show. Fix: no revalidation in that action (`/matches` is dynamic anyway).
3. **A `BEFORE INSERT` trigger runs before the RLS `WITH CHECK`.** The rate-limit trigger answered before the block
   policy did. Harmless here (it only counts), but a trigger that writes elsewhere would run for rows RLS then refuses.
4. **`supabase test db` runs every `.sql` under `supabase/tests/`**, including a shared fixture file, which committed
   test users outside any transaction. Fix: sources and fixture live in `supabase/pgtap/`, and a small build script
   writes self-contained files into `supabase/tests/database/`. CI checks they are in sync.
5. **pgTAP `results_eq` on `name` columns** fails with "could not determine which collation"; compare `text[]` instead.

## Run it locally

Requirements: Node 22, Docker. Nothing is installed globally (the Supabase CLI is a dev dependency).

```bash
npm ci
npm run db:start          # local Supabase on ports 55421/55422 (migrations applied)
npm run db:test           # 76 pgTAP tests
npm run env:local         # writes .env.local (publishable key) and .env.test.local (secret key, tests only)
npm run build && npm run test:e2e
npm run dev               # http://localhost:4500
```

Locally the end-to-end tests can drive an installed browser: `PW_CHANNEL=msedge npm run test:e2e`.

## CI

`.github/workflows/ci.yml` runs on every push: install → strict typecheck → Vitest → start local Supabase →
pgTAP sources in sync → **pgTAP** → **types match the database** → build → **secret scan of the build output** →
Playwright Chromium → **Playwright**.

The first GitHub Actions run (#1, commit `f8ecc0e`) passed every step in 2 min 53 s: the pgTAP step reports
`Files=6, Tests=76 … Result: PASS` and the Playwright step `9 passed`.

Run #2 failed twice, for two different reasons, and both were real: the runner's outgoing connections can take any port in
32768–60999, which includes the local Supabase ports (fix: reserve 55420–55429 before `supabase start`), and on a brand-new
database a Realtime broadcast can be lost (the chat now re-fetches from the database on reconnect, on tab return and every
5 s, and the test requires both browsers to have received broadcasts). A Playwright retry now deletes the first attempt's
users. Since that commit every run has been green, including a forced re-run.

Before the first push, the same workflow was proven locally: `npm run ci:local` (`scripts/run-workflow-locally.mjs`)
reads that workflow file and runs its own `run:` steps, in order, in a **fresh clone** of the last commit against a
**fresh database** (old volumes deleted). The only local differences: `uses:` steps are replaced by the clone and the
local Node 22, and Playwright drives the installed Edge instead of downloading Chromium. The last local run's log is
written to `ci-local-last-run.txt`.

## Deployment

Live at https://meet-proof.vercel.app since 2026-12-18. The hosted database got the same single migration
(`supabase/migrations/20261214000000_meet_schema.sql`) and was checked with one query afterwards: 10 tables, all with
RLS on, 21 policies, the private `avatars` bucket and 5 triggers. Vercel holds only the URL and the publishable key;
`vercel.json` pins the functions to Dublin, next to the database. "Confirm email" is off on the hosted project,
because Supabase's built-in mail only reaches the project's own team.

Demo people come from `scripts/seed-demo.mjs`, which uses **only the public API and the publishable key**: each
person signs up, writes their own profile under RLS, and Ana and Ben like each other, so the database trigger opens
their match and chat. Re-running it changes nothing. On the live database, signed in as Ana the API returns her
2 messages and 1 match; signed in as Lilit it returns 0 and 0; neither can change anyone's `status` (`42501`).

## Not built yet (honest list)

- Bot protection on sign-up (Cloudflare Turnstile with server-side siteverify); email confirmation is off in the local
  config; custom SMTP for real mail (until then, confirmation is off on the live demo too).
- A notice to the user with the decision and an **appeal** path (the decision reason is stored, but not sent).
- Age **assurance** (a typed birth year is a declaration), CSAM hash matching, a published CSAE page: required before a
  real launch of a social or dating product.
- Account deletion and unblock in the UI; older-message paging; unread counts; push notifications; per-IP limits.

## Stack (pinned)

Next.js 16.5.1 · React 19.3.1 · @supabase/supabase-js 2.120.0 · @supabase/ssr 0.12.7 · Supabase CLI 3.6.0 (Postgres
17) · zod 4.6.7 · Zustand 5.1.0 · TypeScript 5.9.3 · Vitest 5.1.2 · Playwright 1.66.0.
