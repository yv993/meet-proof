// Writes .env.local (app: URL + PUBLISHABLE key only) and .env.test.local (tests: may hold the secret key)
// from `supabase status -o json`. The secret key never goes into a NEXT_PUBLIC_ variable.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const raw = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const s = JSON.parse(raw.slice(raw.indexOf('{')));
writeFileSync('.env.local', `NEXT_PUBLIC_SUPABASE_URL=${s.API_URL}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${s.PUBLISHABLE_KEY}\n`);
writeFileSync('.env.test.local', `SUPABASE_URL=${s.API_URL}\nSUPABASE_PUBLISHABLE_KEY=${s.PUBLISHABLE_KEY}\nSUPABASE_SECRET_KEY=${s.SECRET_KEY}\nDB_URL=${s.DB_URL}\n`);
console.log('wrote .env.local and .env.test.local for', s.API_URL);
