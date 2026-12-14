'use client';
import { useActionState } from 'react';
import { moderate } from '@/app/actions';
import type { ActionState } from '@/lib/schemas';

export function ModerateForm({ reportId }: { reportId: string }) {
  const [state, action, pending] = useActionState(moderate, { ok: false } as ActionState);
  return (
    <form action={action} className="stack" data-testid="moderate-form">
      <input type="hidden" name="reportId" value={reportId} />
      <label><span>Decision</span>
        <select name="decision" defaultValue="warn">
          <option value="none">Dismiss: no rule broken</option>
          <option value="warn">Warn the user</option>
          <option value="remove_photo">Remove their photo</option>
          <option value="ban">Ban the user</option>
        </select>
      </label>
      <label><span>Reason sent to the user</span><input name="reason" required minLength={3} maxLength={500} /></label>
      {state.message && <p className={state.ok ? 'ok' : 'err'} role="status">{state.message}</p>}
      <button className="btn" disabled={pending}>Save decision</button>
    </form>
  );
}
