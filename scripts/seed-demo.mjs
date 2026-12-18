// Seeds demo people on a HOSTED Meet project through the public API only (publishable key, no secret key):
// each persona signs up, writes its own profile under RLS, and two of them like each other, so the
// match trigger opens a chat. Passwords are random and go to .env.demo.local (git-ignored), never to stdout.
// Usage: node scripts/seed-demo.mjs <SUPABASE_URL> <PUBLISHABLE_KEY>
// Needs "Confirm email" off on the project (otherwise sign-up returns no session).
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const [url, key] = process.argv.slice(2);
if (!url || !key) throw new Error('usage: node scripts/seed-demo.mjs <url> <publishable key>');

const people = [
  { slug: 'ana', display_name: 'Ana', birth_year: 1996, city: 'Yerevan', bio: 'Climbing on weekends, coffee on weekdays.' },
  { slug: 'ben', display_name: 'Ben', birth_year: 1994, city: 'Yerevan', bio: 'Board games and long walks up Cascade.' },
  { slug: 'lilit', display_name: 'Lilit', birth_year: 1999, city: 'Yerevan', bio: 'Film photography, mostly old Yerevan doors.' },
  { slug: 'davit', display_name: 'Davit', birth_year: 1991, city: 'Yerevan', bio: 'Cooks too much dolma. Looking for tasters.' },
];
const store = '.env.demo.local';
const saved = existsSync(store)
  ? Object.fromEntries(readFileSync(store, 'utf8').split('\n').filter(Boolean).map((l) => l.split('=')))
  : {};

const ids = {};
const clients = {};
for (const p of people) {
  const email = `demo.${p.slug}@example.com`;
  const envKey = `DEMO_${p.slug.toUpperCase()}_PASSWORD`;
  const password = saved[envKey] ?? randomBytes(12).toString('base64url');
  saved[envKey] = password;
  writeFileSync(store, Object.entries(saved).map(([k, v]) => `${k}=${v}`).join('\n') + '\n'); // before sign-up, so a crash never loses one
  const sb = createClient(url, key, { auth: { persistSession: false } });
  let { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) ({ data, error } = await sb.auth.signUp({ email, password }));
  if (error || !data.session) throw new Error(`${p.slug}: ${error?.message ?? 'no session (is Confirm email on?)'}`);
  ids[p.slug] = data.user.id;
  clients[p.slug] = sb;
  const { slug, ...profile } = p;
  // plain insert: column grants forbid updating terms_version, so an upsert is refused (by design)
  const { error: pe } = await sb.from('profiles').insert({ id: data.user.id, ...profile, terms_version: 'v1' });
  if (pe && pe.code !== '23505') throw new Error(`${slug} profile: ${pe.message}`);
  console.log(`ok ${email}`);
}
// Ana and Ben like each other -> the database opens a match and a conversation
for (const [a, b] of [['ana', 'ben'], ['ben', 'ana']]) {
  const { error } = await clients[a].from('likes').insert({ liker_id: ids[a], likee_id: ids[b] });
  if (error && error.code !== '23505') throw new Error(`like ${a}->${b}: ${error.message}`);
}
const { data: match } = await clients.ana.from('matches').select('conversation_id').maybeSingle();
if (!match) throw new Error('no match row: the like trigger did not fire');
const { count } = await clients.ana.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', match.conversation_id);
if (!count) {
  for (const [who, body] of [['ana', 'Hi Ben! Cascade on Saturday?'], ['ben', 'Yes, 11:00 at the bottom of the stairs.']]) {
    const { error } = await clients[who].from('messages').insert({
      conversation_id: match.conversation_id, sender_id: ids[who], client_id: crypto.randomUUID(), body,
    });
    if (error) throw new Error(`message from ${who}: ${error.message}`);
  }
}
console.log('ok match Ana <-> Ben with a chat; passwords in', store);
