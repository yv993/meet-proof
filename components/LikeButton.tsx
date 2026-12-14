'use client';
import { useState, useTransition } from 'react';
import { like } from '@/app/actions';

export function LikeButton({ userId, name }: { userId: string; name: string }) {
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <>
      <button className="btn" disabled={pending || msg !== ''} aria-label={`Like ${name}`}
        onClick={() => start(async () => setMsg((await like(userId)).message ?? ''))}>
        Like
      </button>
      {msg && <p className="ok" role="status">{msg}</p>}
    </>
  );
}
