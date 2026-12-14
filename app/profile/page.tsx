import { PhotoUploader } from '@/components/PhotoUploader';
import { ProfileForm } from '@/components/ProfileForm';
import { requireUser } from '@/lib/auth';
import { signedPhotoUrls } from '@/lib/photos';

export default async function ProfilePage() {
  const { supabase, userId } = await requireUser();
  const { data: profile } = await supabase
    .from('profiles').select('display_name, birth_year, city, bio, photo_path, status').eq('id', userId).maybeSingle();
  const urls = await signedPhotoUrls(supabase, [profile?.photo_path ?? null]);

  return (
    <>
      <h1>{profile ? 'Your profile' : 'Create your profile'}</h1>
      {profile?.status === 'banned' && <p className="err" role="alert">Your account is suspended after a moderation decision.</p>}
      <div className="two">
        <ProfileForm profile={profile} />
        {profile
          ? <PhotoUploader currentUrl={profile.photo_path ? urls.get(profile.photo_path) ?? null : null} />
          : <p className="muted">Save your profile first, then add a photo.</p>}
      </div>
    </>
  );
}
