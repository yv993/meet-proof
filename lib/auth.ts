import { notFound, redirect } from 'next/navigation';
import { createClient, type ServerClient } from '@/lib/supabase/server';

/** The verified user id (getClaims checks the token signature), or null. Never getSession() on the server. */
export async function currentUserId(supabase: ServerClient): Promise<string | null> {
  const { data } = await supabase.auth.getClaims();
  return typeof data?.claims?.sub === 'string' ? data.claims.sub : null;
}

/** For pages and Server Actions: signed in, or back to the start page. */
export async function requireUser() {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) redirect('/');
  return { supabase, userId };
}

/** Admin pages 404 for everyone else (do not even confirm the page exists). The DB checks again in moderate(). */
export async function requireAdmin() {
  const ctx = await requireUser();
  const { data } = await ctx.supabase.rpc('am_i_admin');
  if (data !== true) notFound();
  return ctx;
}
