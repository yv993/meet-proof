import { existsSync } from 'node:fs';
import { service } from './support';

// Each run starts clean: delete earlier test users (@test.local) and their photo folders.
// Deleting the auth user cascades to profiles, likes, matches, messages and reports.
export default async function globalSetup() {
  if (existsSync('.env.test.local')) process.loadEnvFile('.env.test.local');
  await deleteTestUsers();
}

/** Also called when Playwright RETRIES the serial story: the retry signs the same people up again,
 *  so the first attempt's users must go, or /discover shows two identical cards. */
export async function deleteTestUsers() {
  const s = service();
  for (let page = 1; ; page++) {
    const { data, error } = await s.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const old = data.users.filter((u) => u.email?.endsWith('@test.local'));
    for (const u of old) {
      const { data: files } = await s.storage.from('avatars').list(u.id);
      if (files?.length) await s.storage.from('avatars').remove(files.map((f) => `${u.id}/${f.name}`));
      await s.auth.admin.deleteUser(u.id);
    }
    if (data.users.length < 200) break;
  }
}
