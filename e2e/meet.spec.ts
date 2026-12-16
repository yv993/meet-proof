import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { hasExif, sniffImage } from '../lib/image';
import {
  anon, asUser, beat, fillProfile, newPerson, runId, seedUser, service, signInThroughUi, signUpThroughUi,
} from './support';
import { deleteTestUsers } from './global-setup';

// One story, two real people in two browsers, plus a stranger and a moderator:
// sign up -> profile + photo (GPS stripped) -> like -> match -> live chat -> report + block -> chat gone -> ban.
// Between the UI steps, raw API calls check that the DATABASE refuses what the UI merely hides.

test.describe.configure({ mode: 'serial' });

const A = { email: `ani+${runId}@test.local`, name: 'Ani', year: 1996, city: 'Yerevan', bio: 'Hiking, film photography, good coffee.' };
const B = { email: `boris+${runId}@test.local`, name: 'Boris', year: 1993, city: 'Yerevan', bio: 'Jazz on Saturdays. Learning to cook dolma.' };
const photoA = readFileSync('e2e/fixtures/photo-a-with-gps.jpg');
const photoB = readFileSync('e2e/fixtures/photo-b-with-gps.jpg');

let a: { ctx: BrowserContext; page: Page };
let b: { ctx: BrowserContext; page: Page };
let idA = '';
let idB = '';
let conversationId = '';
let stranger: { id: string; email: string };
let moderator: { id: string; email: string };

test.beforeAll(async ({ browser }, testInfo) => {
  if (testInfo.retry > 0) await deleteTestUsers(); // a retry re-runs the whole serial story from sign-up
  a = await newPerson(browser, 'a');
  b = await newPerson(browser, 'b');
  stranger = await seedUser('Chris', 'Yerevan');
  moderator = await seedUser('Dana', 'Gyumri', { admin: true });
});

test.afterAll(async () => {
  await a?.ctx.close();
  await b?.ctx.close();
});

test('A signs up, builds a profile and uploads a photo; the GPS data is gone from the stored file', async () => {
  expect(hasExif(photoA), 'fixture sanity: the original photo carries EXIF/GPS').toBe(true);
  await signUpThroughUi(a.page, A.email);
  await fillProfile(a.page, A);
  await a.page.getByTestId('photo-input').setInputFiles({ name: 'ani.jpg', mimeType: 'image/jpeg', buffer: photoA });
  await expect(a.page.getByTestId('photo-status')).toHaveText('Photo saved.');
  await expect(a.page.getByTestId('my-photo')).toBeVisible();
  await beat(a.page);

  const { data: prof } = await service().from('profiles').select('id, photo_path').eq('display_name', A.name).order('created_at', { ascending: false }).limit(1).single();
  idA = prof!.id;
  expect(prof!.photo_path).toMatch(new RegExp(`^${idA}/[0-9a-f-]{36}\\.jpg$`));
  const { data: stored } = await service().storage.from('avatars').download(prof!.photo_path!);
  const bytes = new Uint8Array(await stored!.arrayBuffer());
  expect(sniffImage(bytes)).toBe('jpg');
  expect(hasExif(bytes), 'stored photo must have no EXIF').toBe(false);
});

test('the server refuses a photo that still carries EXIF, even if a script skips the browser step', async () => {
  const slot = await a.ctx.request.post('/api/photo-uploads', { data: { ext: 'jpg' } });
  expect(slot.status()).toBe(201);
  const { path, token } = await slot.json();
  const up = await anon().storage.from('avatars').uploadToSignedUrl(path, token, photoA, { contentType: 'image/jpeg' });
  expect(up.error).toBeNull();

  const attach = await a.ctx.request.put('/api/me/photo', { data: { path } });
  expect(attach.status()).toBe(422);
  expect(attach.headers()['content-type']).toContain('application/problem+json');
  const { data: left } = await service().storage.from('avatars').list(idA);
  expect(left!.map((f) => `${idA}/${f.name}`)).not.toContain(path);

  // and the API checks ownership and sign-in: another user's path is 403, no session is 401
  const other = await a.ctx.request.put('/api/me/photo', { data: { path: `${stranger.id}/${crypto.randomUUID()}.jpg` } });
  expect(other.status()).toBe(403);
  const signedOut = await fetch('http://localhost:4500/api/photo-uploads', { method: 'POST', body: JSON.stringify({ ext: 'jpg' }) });
  expect(signedOut.status).toBe(401);
});

test('B signs up in a second browser; under-18 is refused', async () => {
  await signUpThroughUi(b.page, B.email);
  const form = b.page.getByTestId('profile-form');
  await form.getByLabel(/Name shown/).fill(B.name);
  await form.getByLabel(/Birth year/).fill(String(new Date().getUTCFullYear() - 16));
  await form.getByLabel(/City/).fill(B.city);
  await form.getByRole('button', { name: 'Save profile' }).click();
  await expect(b.page.getByText('Meet is for people aged 18 and over')).toBeVisible();
  await beat(b.page);
  await fillProfile(b.page, B);
  await b.page.getByTestId('photo-input').setInputFiles({ name: 'boris.jpg', mimeType: 'image/jpeg', buffer: photoB });
  await expect(b.page.getByTestId('photo-status')).toHaveText('Photo saved.');
  const { data } = await service().from('profiles').select('id').eq('display_name', B.name).order('created_at', { ascending: false }).limit(1).single();
  idB = data!.id;
});

test('A likes B, B likes A back: a match appears for both', async () => {
  await a.page.goto('/discover');
  const cardB = a.page.getByTestId('person').filter({ hasText: B.bio });
  await expect(cardB).toBeVisible();
  await beat(a.page);
  await cardB.getByRole('button', { name: /^Like/ }).click();
  await expect(cardB.getByText('Liked.')).toBeVisible();

  await b.page.goto('/discover');
  const cardA = b.page.getByTestId('person').filter({ hasText: A.bio });
  await beat(b.page);
  await cardA.getByRole('button', { name: /^Like/ }).click();
  await expect(cardA.getByText('It is a match!')).toBeVisible();
  await beat(b.page);

  for (const p of [a.page, b.page]) {
    await p.goto('/matches');
    await expect(p.getByTestId('match')).toHaveCount(1);
  }
  const href = await a.page.getByTestId('match').getAttribute('href');
  conversationId = href!.split('/').pop()!;
});

test('chat is live: what A sends appears in B\'s open chat without a reload, and back', async () => {
  await a.page.goto(`/chat/${conversationId}`);
  await b.page.goto(`/chat/${conversationId}`);
  await expect(a.page.getByTestId('live')).toHaveText('● live');
  await expect(b.page.getByTestId('live')).toHaveText('● live');

  await a.page.getByPlaceholder(`Message ${B.name}`).fill('Barev, Boris! Coffee on Saturday?');
  await beat(a.page);
  await a.page.getByRole('button', { name: 'Send' }).click();
  await expect(b.page.getByTestId('message').filter({ hasText: 'Barev, Boris!' })).toBeVisible();

  await b.page.getByPlaceholder(`Message ${A.name}`).fill('Sure, 11:00 at the Cascade?');
  await beat(b.page);
  await b.page.getByRole('button', { name: 'Send' }).click();
  await expect(a.page.getByTestId('message').filter({ hasText: '11:00 at the Cascade' })).toBeVisible();

  await a.page.getByPlaceholder(`Message ${B.name}`).fill('Perfect, see you there.');
  await a.page.getByRole('button', { name: 'Send' }).click();
  await expect(b.page.getByTestId('message').filter({ hasText: 'see you there' })).toBeVisible();
  await expect(a.page.getByText('sending…')).toHaveCount(0);

  // Realtime itself must work, not only the safety re-fetch: both open chats received broadcasts.
  // (On a brand-new database the very first broadcast can be lost while Realtime creates its partition
  // and replication slot; that is why the app also re-fetches, and why we count over the whole exchange.)
  for (const p of [a.page, b.page]) {
    await expect.poll(async () => Number(await p.getByTestId('live').getAttribute('data-broadcasts'))).toBeGreaterThan(0);
  }
  await beat(a.page, 1200);
});

test('a stranger and a visitor get nothing through the raw API', async () => {
  const c = await asUser(stranger.email);
  const read = await c.from('messages').select('id').eq('conversation_id', conversationId);
  expect(read.data).toEqual([]);
  const write = await c.from('messages').insert({ conversation_id: conversationId, sender_id: stranger.id, client_id: crypto.randomUUID(), body: 'hi' });
  expect(write.error?.code).toBe('42501');
  const join = await c.from('conversation_members').insert({ conversation_id: conversationId, user_id: stranger.id });
  expect(join.error?.code).toBe('42501');
  const intoFolder = await c.storage.from('avatars').upload(`${idA}/${crypto.randomUUID()}.jpg`, photoA, { contentType: 'image/jpeg' });
  expect(intoFolder.error, 'uploading into A\'s folder is refused (Storage answers 400, not 403)').not.toBeNull();
  const spoof = await c.from('messages').insert({ conversation_id: conversationId, sender_id: idA, client_id: crypto.randomUUID(), body: 'I am Ani' });
  expect(spoof.error?.code).toBe('42501');

  const v = anon();
  const profiles = await v.from('profiles').select('id');
  expect(profiles.error?.code).toBe('42501');
  const msgs = await v.from('messages').select('id');
  expect(msgs.error?.code).toBe('42501');
});

test('B reports A\'s message and blocks her: the chat is gone for both, in the UI and in the database', async () => {
  const msg = b.page.getByTestId('message').filter({ hasText: 'Barev, Boris!' });
  await msg.getByRole('button', { name: 'Report this message' }).click();
  const dialog = b.page.getByTestId('report-dialog');
  await dialog.getByLabel('Reason').selectOption('harassment');
  await dialog.getByLabel(/What happened/).fill('Kept messaging after I said no.');
  await dialog.getByLabel('Also block them').check();
  await beat(b.page);
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(b.page).toHaveURL(/\/matches\?blocked=1/);
  await expect(b.page.getByTestId('no-matches')).toBeVisible();
  await beat(b.page);

  await a.page.reload();
  await expect(a.page.getByTestId('chat-gone')).toBeVisible();
  await a.page.goto('/matches');
  await expect(a.page.getByTestId('no-matches')).toBeVisible();
  await a.page.goto('/discover');
  await expect(a.page.getByTestId('person').filter({ hasText: B.bio })).toHaveCount(0);
  await beat(a.page);

  const asA = await asUser(A.email);
  expect((await asA.from('messages').select('id').eq('conversation_id', conversationId)).data).toEqual([]);
  expect((await asA.from('profiles').select('id').eq('id', idB)).data).toEqual([]);
  const send = await asA.from('messages').insert({ conversation_id: conversationId, sender_id: idA, client_id: crypto.randomUUID(), body: 'why?' });
  expect(send.error?.code).toBe('42501');
  const photo = await asA.storage.from('avatars').createSignedUrl((await service().from('profiles').select('photo_path').eq('id', idB).single()).data!.photo_path!, 60);
  expect(photo.error, 'A cannot even get a link to B\'s photo').not.toBeNull();
});

test('a normal user gets a 404 on the moderation page', async () => {
  const res = await a.page.goto('/admin');
  expect(res?.status()).toBe(404);
});

test('the moderator sees the snapshot, bans A with a reason, and both steps land in the audit log', async ({ browser }) => {
  const m = await newPerson(browser, 'mod');
  await signInThroughUi(m.page, moderator.email);
  await m.page.goto('/admin');
  const report = m.page.getByTestId('report').filter({ hasText: 'Kept messaging after I said no.' });
  await expect(report.getByTestId('snapshot')).toHaveText('Barev, Boris! Coffee on Saturday?');
  await report.getByLabel('Decision').selectOption('ban');
  await report.getByLabel(/Reason sent/).fill('Harassment after a clear no (rule 2).');
  await beat(m.page);
  await report.getByRole('button', { name: 'Save decision' }).click();
  // the decided report leaves the open queue, and both steps are in the audit log
  await expect(report).toHaveCount(0);
  await expect(m.page.getByTestId('audit')).toContainText('report.ban');
  await expect(m.page.getByTestId('audit')).toContainText('profile.ban');
  await beat(m.page, 1500);
  await m.ctx.close();

  await a.page.goto('/profile');
  await expect(a.page.getByText('Your account is suspended')).toBeVisible();
  const asA = await asUser(A.email);
  const like = await asA.from('likes').insert({ liker_id: idA, likee_id: stranger.id });
  expect(like.error?.code, 'a banned user cannot act').toBe('42501');
  const unban = await asA.from('profiles').update({ status: 'active' }).eq('id', idA);
  expect(unban.error?.code, 'and cannot un-ban herself').toBe('42501');
  const wipe = await asA.from('audit_log').delete().gt('id', 0);
  expect(wipe.error?.code).toBe('42501');
});
