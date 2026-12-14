// Scans the BUILD OUTPUT (.next), not only the source: a secret that ships in a bundle is leaked
// even if the source looks clean. Flags the secret key, any sb_secret_ key, and any JWT whose role is service_role.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

if (existsSync('.env.test.local')) process.loadEnvFile('.env.test.local');
const secret = process.env.SUPABASE_SECRET_KEY;
const hits = [];
let files = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'cache') continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(js|mjs|cjs|json|html|rsc|txt|map|body)$/.test(name)) check(p);
  }
}

function check(p) {
  files++;
  const text = readFileSync(p, 'utf8');
  if (secret && text.includes(secret)) hits.push(`${p}: contains the local SECRET key`);
  if (/sb_secret_[A-Za-z0-9_-]{8,}/.test(text)) hits.push(`${p}: contains an sb_secret_ key`);
  for (const jwt of text.match(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g) ?? []) {
    try {
      const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
      if (payload.role === 'service_role') hits.push(`${p}: contains a service_role JWT`);
    } catch { /* not a JWT */ }
  }
}

walk('.next');
if (hits.length) {
  console.error(`SECRET FOUND in build output:\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`build output clean: ${files} files scanned, no secret key, no sb_secret_, no service_role JWT`);
