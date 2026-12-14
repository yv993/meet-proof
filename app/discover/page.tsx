import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LikeButton } from '@/components/LikeButton';
import { birthYearRange, ageFromBirthYear } from '@/lib/age';
import { requireUser } from '@/lib/auth';
import { signedPhotoUrls } from '@/lib/photos';
import { discoverQuery } from '@/lib/schemas';

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, userId } = await requireUser();
  const { data: me } = await supabase.from('profiles').select('city').eq('id', userId).maybeSingle();
  if (!me) redirect('/profile');

  const q = discoverQuery.parse(await searchParams);
  const city = q.city ?? me.city;
  const { from, to } = birthYearRange(Math.min(q.minAge, q.maxAge), Math.max(q.minAge, q.maxAge));

  // RLS already hides banned people and anyone on either side of a block; we only filter.
  const [{ data: people }, { data: liked }] = await Promise.all([
    supabase.from('profiles')
      .select('id, display_name, birth_year, city, bio, photo_path')
      .ilike('city', city.replace(/[%_]/g, ''))
      .gte('birth_year', from).lte('birth_year', to)
      .neq('id', userId)
      .order('created_at', { ascending: false })
      .limit(48),
    supabase.from('likes').select('likee_id'),
  ]);
  const likedIds = new Set((liked ?? []).map((l) => l.likee_id));
  const list = (people ?? []).filter((p) => !likedIds.has(p.id));
  const urls = await signedPhotoUrls(supabase, list.map((p) => p.photo_path));

  return (
    <>
      <h1>People in {city}</h1>
      <form className="filters" method="get">
        <label><span>City</span><input name="city" defaultValue={city} /></label>
        <label><span>Age from</span><input name="minAge" type="number" min={18} max={99} defaultValue={q.minAge} /></label>
        <label><span>to</span><input name="maxAge" type="number" min={18} max={99} defaultValue={q.maxAge} /></label>
        <button className="btn ghost">Filter</button>
      </form>
      {list.length === 0 ? (
        <p className="muted">Nobody new here yet. Try another city, or check your <Link href="/matches">matches</Link>.</p>
      ) : (
        <ul className="grid list" data-testid="people">
          {list.map((p) => (
            <li key={p.id} className="card" data-testid="person">
              {p.photo_path && urls.get(p.photo_path)
                ? <img src={urls.get(p.photo_path)} alt={`Photo of ${p.display_name}`} className="photo" />
                : <div className="photo" aria-hidden />}
              <div className="body">
                <h2>{p.display_name}, {ageFromBirthYear(p.birth_year)}</h2>
                <p className="muted" style={{ margin: 0 }}>{p.city}{p.bio ? ` · ${p.bio}` : ''}</p>
                <LikeButton userId={p.id} name={p.display_name} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
