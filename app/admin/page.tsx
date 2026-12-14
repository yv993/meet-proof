import { ModerateForm } from '@/components/ModerateForm';
import { requireAdmin } from '@/lib/auth';

type Snapshot = { profile?: { display_name?: string; city?: string; bio?: string } | null; message?: { body?: string; sent_at?: string } | null };

export default async function AdminPage() {
  const { supabase } = await requireAdmin();
  const [{ data: reports }, { data: audit }] = await Promise.all([
    supabase.from('reports')
      .select('id, reporter_id, target_user_id, reason, details, snapshot, priority, created_at')
      .eq('status', 'open').order('priority').order('created_at').limit(50),
    supabase.from('audit_log').select('id, actor_id, action, target_type, target_id, after, at').order('at', { ascending: false }).limit(20),
  ]);
  const ids = [...new Set((reports ?? []).flatMap((r) => [r.reporter_id, r.target_user_id]))];
  const { data: people } = ids.length ? await supabase.from('profiles').select('id, display_name, status').in('id', ids) : { data: [] };
  const name = (id: string) => people?.find((p) => p.id === id)?.display_name ?? id.slice(0, 8);

  return (
    <>
      <h1>Moderation queue</h1>
      <p className="muted">Admins see the reported snapshot, never the rest of a private chat. Every decision needs a reason and is logged.</p>
      {!reports?.length ? <p data-testid="queue-empty">No open reports.</p> : (
        <div className="queue" data-testid="queue">
          {reports.map((r) => {
            const snap = r.snapshot as Snapshot;
            return (
              <article key={r.id} className="report" data-testid="report">
                <p className="label">Priority {r.priority} · {r.reason} · {new Date(r.created_at).toLocaleString()}</p>
                <p><strong>{name(r.reporter_id)}</strong> reported <strong>{name(r.target_user_id)}</strong>{r.details ? `: “${r.details}”` : ''}</p>
                {snap.message?.body && <blockquote data-testid="snapshot">{snap.message.body}</blockquote>}
                <ModerateForm reportId={r.id} />
              </article>
            );
          })}
        </div>
      )}
      <h2 style={{ marginTop: 'var(--s-8)' }}>Audit log (append-only)</h2>
      <table data-testid="audit">
        <thead><tr><th>When</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
        <tbody>
          {(audit ?? []).map((a) => (
            <tr key={a.id}><td>{new Date(a.at).toLocaleString()}</td><td>{a.action}</td><td>{a.target_type} {a.target_id.slice(0, 8)}</td><td><code>{JSON.stringify(a.after)}</code></td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
