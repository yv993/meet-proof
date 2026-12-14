import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { signedPhotoUrls } from '@/lib/photos';

export default async function MatchesPage({ searchParams }: { searchParams: Promise<{ blocked?: string }> }) {
  const { supabase, userId } = await requireUser();
  const { blocked } = await searchParams;
  const { data: matches } = await supabase
    .from('matches').select('conversation_id, user_a, user_b, created_at').order('created_at', { ascending: false });
  const peerIds = (matches ?? []).map((m) => (m.user_a === userId ? m.user_b : m.user_a));
  const { data: peers } = peerIds.length
    ? await supabase.from('profiles').select('id, display_name, photo_path').in('id', peerIds)
    : { data: [] };
  const byId = new Map((peers ?? []).map((p) => [p.id, p]));
  const urls = await signedPhotoUrls(supabase, (peers ?? []).map((p) => p.photo_path));

  return (
    <>
      <h1>Matches</h1>
      {blocked && <p className="ok" role="status">Blocked. You will not see each other again.</p>}
      {!matches?.length ? (
        <p className="muted" data-testid="no-matches">No matches yet. When someone you liked likes you back, they appear here.</p>
      ) : (
        <ul className="list" data-testid="matches">
          {matches.map((m) => {
            const peer = byId.get(m.user_a === userId ? m.user_b : m.user_a);
            if (!peer) return null;
            const url = peer.photo_path ? urls.get(peer.photo_path) : undefined;
            return (
              <li key={m.conversation_id}>
                <Link className="row" href={`/chat/${m.conversation_id}`} data-testid="match">
                  {url ? <img src={url} alt="" /> : <span className="avatar" aria-hidden />}
                  <strong>{peer.display_name}</strong>
                  <span className="muted">Open chat →</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
