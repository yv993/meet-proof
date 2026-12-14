import type { Metadata } from 'next';
import Link from 'next/link';
import './tokens.css';
import './globals.css';
import { signOut } from '@/app/actions';
import { currentUserId } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'Meet: a small, safe social app',
  description: 'Proof project: Next.js 16 + Supabase with row-level security tested as three users.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  const isAdmin = userId ? (await supabase.rpc('am_i_admin')).data === true : false;

  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <header className="top">
          <Link href="/" className="brand">meet</Link>
          {userId && (
            <nav aria-label="Main">
              <Link href="/discover">Discover</Link>
              <Link href="/matches">Matches</Link>
              <Link href="/profile">Profile</Link>
              {isAdmin && <Link href="/admin">Moderation</Link>}
              <form action={signOut}>
                <button type="submit" className="link">Sign out</button>
              </form>
            </nav>
          )}
        </header>
        <main id="main">{children}</main>
        <footer className="foot">
          <Link href="/terms">Terms &amp; community rules</Link>
          <span>No money features. Reports are reviewed within 24 h.</span>
        </footer>
      </body>
    </html>
  );
}
