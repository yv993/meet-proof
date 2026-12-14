import type { ServerClient } from '@/lib/supabase/server';

/** Short-lived signed URLs (5 min). Storage checks the "avatars: read visible" policy when each is created. */
export async function signedPhotoUrls(supabase: ServerClient, paths: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const { data } = await supabase.storage.from('avatars').createSignedUrls(wanted, 300);
  for (const item of data ?? []) if (item.path && item.signedUrl) out.set(item.path, item.signedUrl);
  return out;
}
