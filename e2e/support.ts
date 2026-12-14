import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { appendFileSync, mkdirSync } from 'node:fs';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { Database } from '../lib/database.types';

const url = () => process.env.SUPABASE_URL!;
export const PASSWORD = 'correct horse battery';
export const runId = Date.now().toString(36);
export const film = process.env.FILM === '1';

/** Test-side admin client (secret key). Used only to create fixtures and to inspect results. */
export function service(): SupabaseClient<Database> {
  return createClient<Database>(url(), process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
}

/** A plain client signed in as a real user, talking to the real REST API, exactly like an attacker's script. */
export async function asUser(email: string): Promise<SupabaseClient<Database>> {
  const c = createClient<Database>(url(), process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return c;
}

export function anon(): SupabaseClient<Database> {
  return createClient<Database>(url(), process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
}

/** Creates a confirmed user with a profile straight through the admin API (for the stranger and the moderator). */
export async function seedUser(name: string, city: string, opts: { admin?: boolean } = {}) {
  const s = service();
  const email = `${name.toLowerCase()}+${runId}@test.local`;
  const { data, error } = await s.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  const { error: pErr } = await s.from('profiles').insert({ id, display_name: name, birth_year: 1990, city, terms_version: 'v1' });
  if (pErr) throw pErr;
  if (opts.admin) {
    const { error: aErr } = await s.from('admins').insert({ user_id: id });
    if (aErr) throw aErr;
  }
  return { id, email };
}

export async function newPerson(browser: Browser, label: string, x = 0): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({
    viewport: { width: 640, height: 720 },
    ...(film ? { recordVideo: { dir: `film/raw/${label}`, size: { width: 640, height: 720 } } } : {}),
  });
  const page = await ctx.newPage();
  void x;
  if (film) {
    // the film script lines the three recordings up on one clock
    mkdirSync('film/raw', { recursive: true });
    appendFileSync('film/raw/timeline.jsonl', JSON.stringify({ label, t: Date.now() }) + '\n');
  }
  return { ctx, page };
}

/** Film mode only: a short pause so a viewer can follow. Tests never depend on it. */
export async function beat(page: Page, ms = 1100) {
  if (film) await page.waitForTimeout(ms);
}

export async function signUpThroughUi(page: Page, email: string) {
  await page.goto('/');
  const form = page.getByTestId('signup-form');
  await form.getByLabel('Email').fill(email);
  await form.getByLabel(/Password/).fill(PASSWORD);
  await form.getByRole('checkbox').check();
  await beat(page);
  await form.getByRole('button', { name: 'Sign up' }).click();
  await expect(page).toHaveURL(/\/profile$/);
}

export async function fillProfile(page: Page, p: { name: string; year: number; city: string; bio: string }) {
  const form = page.getByTestId('profile-form');
  await form.getByLabel(/Name shown/).fill(p.name);
  await form.getByLabel(/Birth year/).fill(String(p.year));
  await form.getByLabel(/City/).fill(p.city);
  await form.getByLabel(/About you/).fill(p.bio);
  await beat(page);
  await form.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
}

export async function signInThroughUi(page: Page, email: string) {
  await page.goto('/');
  const form = page.getByTestId('signin-form');
  await form.getByLabel('Email').fill(email);
  await form.getByLabel('Password').fill(PASSWORD);
  await form.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/discover/);
}
