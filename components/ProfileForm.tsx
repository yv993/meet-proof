'use client';
import { useActionState } from 'react';
import { saveProfile } from '@/app/actions';
import type { ActionState } from '@/lib/schemas';

type Initial = { display_name: string; birth_year: number; city: string; bio: string } | null;

export function ProfileForm({ profile }: { profile: Initial }) {
  const [state, action, pending] = useActionState(saveProfile, { ok: false } as ActionState);
  const err = (f: string) => state.fieldErrors?.[f]?.[0];
  return (
    <form action={action} className="stack" data-testid="profile-form">
      <label><span>Name shown to others</span><input name="displayName" defaultValue={profile?.display_name} required maxLength={40} /></label>
      {err('displayName') && <p className="err">{err('displayName')}</p>}
      <label><span>Birth year (we never store the full date)</span><input name="birthYear" type="number" inputMode="numeric" defaultValue={profile?.birth_year} required /></label>
      {err('birthYear') && <p className="err" role="alert">{err('birthYear')}</p>}
      <label><span>City (never your exact location)</span><input name="city" defaultValue={profile?.city} required maxLength={60} /></label>
      {err('city') && <p className="err">{err('city')}</p>}
      <label><span>About you</span><textarea name="bio" rows={4} maxLength={500} defaultValue={profile?.bio} /></label>
      {state.message && <p className={state.ok ? 'ok' : 'err'} role="status">{state.message}</p>}
      <button className="btn" disabled={pending}>Save profile</button>
    </form>
  );
}
