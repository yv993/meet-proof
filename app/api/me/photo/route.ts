import { problem } from '@/lib/http';
import { currentUserId } from '@/lib/auth';
import { hasExif, sniffImage } from '@/lib/image';
import { attachPhotoRequest, PHOTO_PATH_RE } from '@/lib/schemas';
import { createClient } from '@/lib/supabase/server';

// PUT /api/me/photo  {path}  ->  200 {photo_path}
// Attaches an uploaded file to the caller's profile, after checking what the bytes really are and
// that no EXIF (GPS) survived. A file that fails is deleted, never shown.
export async function PUT(request: Request) {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) return problem(401, 'Sign in first');

  const parsed = attachPhotoRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return problem(400, 'Bad request', 'path is not a photo path');
  const { path } = parsed.data;
  if (PHOTO_PATH_RE.exec(path)?.[1] !== userId) return problem(403, 'Not your file');

  const bucket = supabase.storage.from('avatars');
  const { data: blob, error } = await bucket.download(path);
  if (error || !blob) return problem(404, 'File not found');

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind || !path.endsWith(`.${kind}`)) {
    await bucket.remove([path]);
    return problem(415, 'Not an image', 'the file content does not match a JPEG, PNG or WebP');
  }
  if (hasExif(bytes)) {
    await bucket.remove([path]);
    return problem(422, 'Photo still has EXIF data', 'location and camera data must be removed before upload');
  }

  const { data: before } = await supabase.from('profiles').select('photo_path').eq('id', userId).single();
  const { error: updateError } = await supabase.from('profiles').update({ photo_path: path }).eq('id', userId);
  if (updateError) return problem(409, 'Create your profile first');
  if (before?.photo_path && before.photo_path !== path) await bucket.remove([before.photo_path]);

  return Response.json({ photo_path: path }, { headers: { 'cache-control': 'no-store' } });
}
