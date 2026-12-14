import { problem } from '@/lib/http';
import { currentUserId } from '@/lib/auth';
import { uploadRequest } from '@/lib/schemas';
import { createClient } from '@/lib/supabase/server';

// POST /api/photo-uploads  {ext}  ->  201 {path, token}
// The photo goes from the browser straight to Storage with this one-time signed URL (never through
// a function body, which Vercel caps at 4.5 MB). The path is always inside the caller's own folder.
export async function POST(request: Request) {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) return problem(401, 'Sign in first');

  const parsed = uploadRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return problem(400, 'Bad request', 'ext must be jpg, png or webp');

  const path = `${userId}/${crypto.randomUUID()}.${parsed.data.ext}`;
  const { data, error } = await supabase.storage.from('avatars').createSignedUploadUrl(path);
  if (error || !data) return problem(500, 'Could not prepare the upload');
  return Response.json({ path: data.path, token: data.token }, { status: 201, headers: { 'cache-control': 'no-store' } });
}
