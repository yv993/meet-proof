import { redirect } from 'next/navigation';
import { AuthForms } from '@/components/AuthForms';
import { currentUserId } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export default async function Home() {
  const supabase = await createClient();
  if (await currentUserId(supabase)) redirect('/discover');
  return (
    <section className="hero">
      <h1>Meet people in your city.</h1>
      <p>A small social app built to prove one thing: the database itself decides who can see what. Block someone and they are gone, everywhere.</p>
      <AuthForms />
    </section>
  );
}
