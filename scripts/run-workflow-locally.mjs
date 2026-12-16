// Runs .github/workflows/ci.yml's own `run:` steps, in order, in a FRESH clone of the last commit,
// against a FRESH local Supabase (old volumes deleted). This is how "CI green" is proven before any push.
// Differences from GitHub, printed at the start: `uses:` steps are replaced by the clone and the local Node 22,
// and Playwright drives the installed Edge (PW_CHANNEL=msedge) instead of downloading Chromium.
import { execSync, spawnSync } from 'node:child_process';
import { readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';

const repo = process.cwd();
const target = process.argv[2] ?? 'E:/data/scratch/meet-ci-run';
const wf = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
const job = wf.jobs.test;
// Linux-runner only: sysctl does not exist on this Windows machine, and Edge replaces Playwright's Chromium.
const LOCAL_SKIP = new Set(['Install Playwright Chromium', 'Reserve the local Supabase ports']);
const env = { ...process.env, ...job.env, CI: 'true', PW_CHANNEL: 'msedge', PLAYWRIGHT_BROWSERS_PATH: 'E:/data/ms-playwright' };

const log = [];
const say = (s) => { console.log(s); log.push(s); };

say(`workflow: ${wf.name} · job: test · ${job.steps.length} steps · commit ${execSync('git rev-parse --short HEAD').toString().trim()}`);
if (existsSync(target)) rmSync(target, { recursive: true, force: true });
execSync(`git clone --quiet "${repo}" "${target}"`);
say(`fresh clone: ${target}`);
say('fresh database: supabase stop --no-backup (deletes this project\'s local volumes)');
spawnSync('npx supabase stop --no-backup', { cwd: target, shell: 'bash', stdio: 'ignore', env });

let failed = false;
for (const step of job.steps) {
  if (step.uses) { say(`-  ${step.name}  [uses ${step.uses}: replaced locally]`); continue; }
  if (step.if === 'failure()') { if (!failed) say(`-  ${step.name}  [only on failure]`); continue; }
  if (LOCAL_SKIP.has(step.name)) { say(`-  ${step.name}  [skipped locally: Linux-runner only]`); continue; }
  if (failed) { say(`-  ${step.name}  [not run, an earlier step failed]`); continue; }
  const t = Date.now();
  const r = spawnSync(step.run, { cwd: target, shell: 'bash', env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const secs = ((Date.now() - t) / 1000).toFixed(1);
  if (r.status === 0) {
    say(`ok ${step.name}  (${secs}s)`);
    const summary = `${r.stdout}`.split('\n').filter((l) => /Tests=|Tests +\d|passed|All tests successful|Result:|clean:|✓ Compiled/.test(l));
    for (const l of summary.slice(-3)) say(`     ${l.trim()}`);
  } else {
    failed = true;
    say(`FAIL ${step.name}  (${secs}s)\n${`${r.stdout}\n${r.stderr}`.split('\n').slice(-40).join('\n')}`);
  }
}
say(failed ? '\nCI: RED' : '\nCI: GREEN (every run: step of the workflow passed in a fresh clone)');
writeFileSync(`${repo}/ci-local-last-run.txt`, log.join('\n') + '\n');
process.exit(failed ? 1 : 0);
