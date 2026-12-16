'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { blockUser, reportUser, sendMessage } from '@/app/actions';
import { REPORT_REASONS, type ActionState } from '@/lib/schemas';
import { getBrowserClient } from '@/lib/supabase/browser';
import { createChatStore, type ChatMessage } from '@/components/chat-store';

type Props = {
  conversationId: string;
  me: string;
  peer: { id: string; name: string; photoUrl: string | null };
  initial: ChatMessage[];
};

export function ChatRoom({ conversationId, me, peer, initial }: Props) {
  const [store] = useState(() => createChatStore(initial));
  const messages = useStore(store, (s) => s.messages);
  const reportingMessageId = useStore(store, (s) => s.reportingMessageId);
  const [draft, setDraft] = useState('');
  const [live, setLive] = useState(false);
  const [broadcasts, setBroadcasts] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Realtime only says "something new"; we then read the rows through RLS (DB = source of truth).
  // Broadcast is not guaranteed delivery (a dropped socket, or a brand-new database whose Realtime
  // partition and replication slot are still being created), so the chat also re-fetches what it may
  // have missed: when it (re)connects, when the tab comes back, when the network returns, and every
  // 5 s while the tab is visible. Each re-fetch is one indexed query for ids above the last one seen.
  useEffect(() => {
    const supabase = getBrowserClient();
    let cancelled = false;
    const catchUp = async () => {
      const { data } = await supabase
        .from('messages')
        .select('id, client_id, sender_id, body, created_at')
        .eq('conversation_id', conversationId)
        .gt('id', store.getState().lastId())
        .order('id', { ascending: true })
        .limit(100);
      if (!cancelled && data) store.getState().merge(data);
    };
    let channel: ReturnType<typeof supabase.channel> | undefined;
    (async () => {
      await supabase.realtime.setAuth(); // private channel: the realtime.messages policy checks this JWT
      channel = supabase
        .channel(`conversation:${conversationId}`, { config: { private: true } })
        .on('broadcast', { event: 'message' }, () => {
          setBroadcasts((n) => n + 1);
          void catchUp();
        })
        .subscribe((status) => {
          setLive(status === 'SUBSCRIBED');
          if (status === 'SUBSCRIBED') void catchUp(); // fill any gap while we were connecting
        });
    })();
    const onBack = () => {
      if (document.visibilityState === 'visible') void catchUp();
    };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('online', onBack);
    const safety = window.setInterval(onBack, 5000);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('online', onBack);
      window.clearInterval(safety);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [conversationId, store]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  async function send(body: string, clientId: string = crypto.randomUUID()) {
    store.getState().addPending({ clientId, senderId: me, body, createdAt: new Date().toISOString() });
    const res = await sendMessage({ conversationId, clientId, body });
    if (res.ok) store.getState().merge([res.row]);
    else store.getState().markFailed(clientId);
  }

  function openReport(messageId: number | null) {
    store.getState().openReport(messageId);
    dialogRef.current?.showModal();
  }

  return (
    <section className="chat" aria-label={`Chat with ${peer.name}`}>
      <header>
        <div className="who">
          {peer.photoUrl ? <img src={peer.photoUrl} alt="" className="avatar" /> : <span className="avatar" aria-hidden />}
          <strong>{peer.name}</strong>
          <span className="muted" data-testid="live" data-broadcasts={broadcasts}>{live ? '● live' : '○ connecting'}</span>
        </div>
        <div style={{ display: 'flex', gap: 'var(--s-3)' }}>
          <button className="btn ghost" onClick={() => openReport(null)}>Report</button>
          <form action={async () => { await blockUser(peer.id); }}>
            <button className="btn danger" data-testid="block">Block</button>
          </form>
        </div>
      </header>

      <ol className="msgs" ref={listRef} data-testid="messages" aria-live="polite">
        {messages.map((m) => (
          <li key={m.clientId} className={`msg ${m.senderId === me ? 'mine' : ''}`} data-testid="message">
            <span>{m.body}</span>
            <small>
              {m.state === 'sending' && 'sending…'}
              {m.state === 'failed' && (
                <>not sent · <button className="link" onClick={() => void send(m.body, m.clientId)}>retry</button></>
              )}
              {m.state === 'sent' && new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {m.senderId !== me && m.id !== null && (
                <> · <button className="link" onClick={() => openReport(m.id)} aria-label="Report this message">report</button></>
              )}
            </small>
          </li>
        ))}
      </ol>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          const body = draft.trim();
          if (!body) return;
          setDraft('');
          void send(body);
        }}
      >
        <label className="skip" htmlFor="composer">Message</label>
        <input id="composer" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} placeholder={`Message ${peer.name}`} autoComplete="off" />
        <button className="btn">Send</button>
      </form>

      <ReportDialog dialogRef={dialogRef} targetUserId={peer.id} conversationId={conversationId} messageId={reportingMessageId} />
    </section>
  );
}

function ReportDialog({ dialogRef, targetUserId, conversationId, messageId }: {
  dialogRef: React.RefObject<HTMLDialogElement | null>; targetUserId: string; conversationId: string; messageId: number | null;
}) {
  const [state, action, pending] = useActionState(reportUser, { ok: false } as ActionState);
  return (
    <dialog ref={dialogRef} aria-labelledby="rep-h" data-testid="report-dialog">
      <form action={action} className="stack">
        <h2 id="rep-h">{messageId ? 'Report this message' : 'Report this person'}</h2>
        <input type="hidden" name="targetUserId" value={targetUserId} />
        <input type="hidden" name="conversationId" value={conversationId} />
        <input type="hidden" name="messageId" value={messageId ?? ''} />
        <label><span>Reason</span>
          <select name="reason" defaultValue="harassment">
            {REPORT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label><span>What happened? (optional)</span><textarea name="details" rows={3} maxLength={1000} /></label>
        <label className="check"><input type="checkbox" name="alsoBlock" /> Also block them</label>
        {state.message && <p className={state.ok ? 'ok' : 'err'} role="status">{state.message}</p>}
        <div style={{ display: 'flex', gap: 'var(--s-3)' }}>
          <button className="btn danger" disabled={pending}>Send report</button>
          <button type="button" className="btn ghost" onClick={() => dialogRef.current?.close()}>Close</button>
        </div>
      </form>
    </dialog>
  );
}
