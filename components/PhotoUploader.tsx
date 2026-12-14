'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { getBrowserClient } from '@/lib/supabase/browser';

// 1) re-encode in the browser through a canvas: this drops EXIF (GPS, camera) and caps the size;
// 2) ask our API for a one-time signed upload URL inside our own folder;
// 3) upload straight to Storage; 4) ask our API to attach it (the server re-checks for EXIF).
async function reencode(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.85),
  );
}

export function PhotoUploader({ currentUrl }: { currentUrl: string | null }) {
  const router = useRouter();
  const [status, setStatus] = useState<string>('');
  const [busy, setBusy] = useState(false);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatus('Removing location data…');
    try {
      const clean = await reencode(file);
      const slot = await fetch('/api/photo-uploads', { method: 'POST', body: JSON.stringify({ ext: 'jpg' }) });
      if (!slot.ok) throw new Error((await slot.json()).title);
      const { path, token } = (await slot.json()) as { path: string; token: string };
      setStatus('Uploading…');
      const { error } = await getBrowserClient().storage.from('avatars').uploadToSignedUrl(path, token, clean, { contentType: 'image/jpeg' });
      if (error) throw new Error(error.message);
      const attach = await fetch('/api/me/photo', { method: 'PUT', body: JSON.stringify({ path }) });
      if (!attach.ok) throw new Error((await attach.json()).title);
      setStatus('Photo saved.');
      router.refresh();
    } catch (err) {
      setStatus(`Upload failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  return (
    <div className="stack" style={{ display: 'grid', gap: 'var(--s-3)', maxWidth: 280 }}>
      {currentUrl ? <img src={currentUrl} alt="Your profile photo" className="photo" data-testid="my-photo" /> : <div className="photo" aria-hidden />}
      <label><span>Profile photo (JPEG, PNG or WebP)</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onChange} disabled={busy} data-testid="photo-input" />
      </label>
      <p role="status" className="muted" data-testid="photo-status">{status}</p>
    </div>
  );
}
