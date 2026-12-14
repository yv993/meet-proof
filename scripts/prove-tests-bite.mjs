// Mutation check for the RLS tests: plant one realistic security bug at a time, run `supabase test db`,
// and REQUIRE it to fail. Then reset the database. A test suite that stays green on a planted bug proves nothing.
// Usage: node scripts/prove-tests-bite.mjs   (local stack must be running; takes a few minutes)
import { execSync } from 'node:child_process';

const DB_CONTAINER = 'supabase_db_proof-social-mvp';
const MUTATIONS = [
  {
    name: 'the Tner bug: any signed-in user reads every message',
    sql: `drop policy "messages: read in my chats" on public.messages;
          create policy "messages: read in my chats" on public.messages for select to authenticated using (true);`,
  },
  {
    name: 'a block that only hides one direction (profiles forget the blocked side)',
    sql: `drop policy "profiles: read visible" on public.profiles;
          create policy "profiles: read visible" on public.profiles for select to authenticated
          using (id = (select auth.uid()) or not exists (select 1 from public.blocks b where b.blocker_id = (select auth.uid()) and b.blocked_id = id));`,
  },
  {
    name: 'a "harmless" grant that lets users wipe the audit log (TRUNCATE ignores RLS)',
    sql: `grant truncate on public.audit_log to authenticated;`,
  },
  {
    name: 'RLS switched off on likes during a hurried migration',
    sql: `alter table public.likes disable row level security; grant select on public.likes to authenticated;`,
  },
  {
    name: 'an UPDATE policy without WITH CHECK (a row can be handed to someone else)',
    sql: `drop policy "profiles: edit own" on public.profiles;
          create policy "profiles: edit own" on public.profiles for update to authenticated using (id = (select auth.uid()));`,
  },
];

const sh = (cmd, input) => {
  try {
    return { ok: true, out: execSync(cmd, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};

let caught = 0;
for (const m of MUTATIONS) {
  const applied = sh(`docker exec -i ${DB_CONTAINER} psql -U postgres -d postgres -v ON_ERROR_STOP=1`, m.sql);
  if (!applied.ok) throw new Error(`could not plant mutation "${m.name}":\n${applied.out}`);
  const run = sh('npx supabase test db');
  const failed = [...run.out.matchAll(/^\s*# Failed test \d+: "(.+)"$/gm)].map((x) => x[1]);
  const red = !run.ok && /Result: FAIL/.test(run.out);
  console.log(`${red ? 'CAUGHT ' : 'MISSED '} ${m.name}`);
  for (const f of failed.slice(0, 4)) console.log(`         failing test: ${f}`);
  if (red) caught++;
  sh('npx supabase db reset');
}
const final = sh('npx supabase test db');
console.log(`\n${caught}/${MUTATIONS.length} planted bugs caught; after reset the suite is ${final.ok ? 'green again' : 'STILL RED'}`);
process.exit(caught === MUTATIONS.length && final.ok ? 0 : 1);
