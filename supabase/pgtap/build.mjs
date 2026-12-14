// Pastes fixture.sql into each src/*.sql at the "-- @fixture" line and writes database/*.sql.
// The generated files are plain SQL, so `supabase test db` (pg_prove) runs them as they are.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const fixture = readFileSync(new URL('fixture.sql', dir), 'utf8').trim();
for (const f of readdirSync(new URL('src/', dir)).filter((n) => n.endsWith('.sql'))) {
  const src = readFileSync(new URL(`src/${f}`, dir), 'utf8');
  const out = `-- GENERATED from supabase/pgtap/src/${f} by supabase/pgtap/build.mjs. Edit the source, not this file.\n` +
    src.split('-- @fixture').join(fixture);
  writeFileSync(new URL(`../tests/database/${f}`, dir), out);
}
console.log('pgTAP files built');
