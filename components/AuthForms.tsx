'use client';
import { useActionState } from 'react';
import { signIn, signUp } from '@/app/actions';
import type { ActionState } from '@/lib/schemas';

const initial: ActionState = { ok: false };

function Errors({ state, field }: { state: ActionState; field: string }) {
  const list = state.fieldErrors?.[field];
  return list?.length ? <p className="err" id={`${field}-err`}>{list[0]}</p> : null;
}

export function AuthForms() {
  const [up, signUpAction, upPending] = useActionState(signUp, initial);
  const [inn, signInAction, inPending] = useActionState(signIn, initial);
  return (
    <div className="two">
      <form action={signUpAction} className="stack panel" aria-labelledby="su-h" data-testid="signup-form">
        <h2 id="su-h">Create an account</h2>
        <label><span>Email</span><input name="email" type="email" autoComplete="email" required /></label>
        <Errors state={up} field="email" />
        <label><span>Password (10+ characters)</span><input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        <Errors state={up} field="password" />
        <label className="check"><input name="acceptTerms" type="checkbox" required /> I am 18+ and accept the <a href="/terms">terms and community rules</a></label>
        <Errors state={up} field="acceptTerms" />
        {up.message && !up.ok && <p className="err" role="alert">{up.message}</p>}
        <button className="btn" disabled={upPending}>Sign up</button>
      </form>
      <form action={signInAction} className="stack panel" aria-labelledby="si-h" data-testid="signin-form">
        <h2 id="si-h">Sign in</h2>
        <label><span>Email</span><input name="email" type="email" autoComplete="email" required /></label>
        <label><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
        {inn.message && !inn.ok && <p className="err" role="alert">{inn.message}</p>}
        <button className="btn ghost" disabled={inPending}>Sign in</button>
      </form>
    </div>
  );
}
