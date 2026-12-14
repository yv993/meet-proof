import { describe, expect, it } from 'vitest';
import { birthYearRange, maxBirthYear } from '@/lib/age';
import { attachPhotoRequest, discoverQuery, messageInput, profileInput, reportInput, signUpInput } from '@/lib/schemas';

const now = new Date();

describe('shared zod schemas (the same objects run in the form and on the server)', () => {
  it('refuses under-18 birth years, like the database trigger does', () => {
    expect(profileInput.safeParse({ displayName: 'Ani', birthYear: maxBirthYear(now) + 1, city: 'Yerevan' }).success).toBe(false);
    expect(profileInput.safeParse({ displayName: 'Ani', birthYear: maxBirthYear(now), city: 'Yerevan' }).success).toBe(true);
  });
  it('needs the terms box and a 10+ character password to sign up', () => {
    expect(signUpInput.safeParse({ email: 'a@b.am', password: 'short' }).success).toBe(false);
    expect(signUpInput.safeParse({ email: 'a@b.am', password: 'long enough pw', acceptTerms: 'on' }).success).toBe(true);
  });
  it('trims messages and refuses blank ones', () => {
    const base = { conversationId: crypto.randomUUID(), clientId: crypto.randomUUID() };
    expect(messageInput.safeParse({ ...base, body: '   ' }).success).toBe(false);
    expect(messageInput.parse({ ...base, body: '  hi  ' }).body).toBe('hi');
  });
  it('accepts only known report reasons', () => {
    expect(reportInput.safeParse({ targetUserId: crypto.randomUUID(), reason: 'because' }).success).toBe(false);
  });
  it('only accepts photo paths shaped "<uuid>/<uuid>.<ext>" (no ../ tricks)', () => {
    const u = crypto.randomUUID();
    expect(attachPhotoRequest.safeParse({ path: `${u}/${crypto.randomUUID()}.jpg` }).success).toBe(true);
    expect(attachPhotoRequest.safeParse({ path: `${u}/../other/x.jpg` }).success).toBe(false);
  });
  it('falls back to safe defaults for junk search params', () => {
    expect(discoverQuery.parse({ minAge: 'abc', maxAge: '500' })).toMatchObject({ minAge: 18, maxAge: 99 });
  });
  it('turns an age filter into an inclusive birth-year range', () => {
    expect(birthYearRange(25, 30, new Date('2026-06-01'))).toEqual({ from: 1996, to: 2001 });
  });
});
