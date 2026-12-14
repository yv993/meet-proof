'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  credentialsInput, fieldErrors, messageInput, moderateInput, profileInput, reportInput, signUpInput,
  TERMS_VERSION, uuid, type ActionState,
} from '@/lib/schemas';

// Every action: validate with the shared zod schema, check who the user is INSIDE the action,
// then let RLS decide again in the database. Errors from Postgres are mapped to plain words.

function dbMessage(code: string | undefined, fallback: string): string {
  if (code === '42501') return 'You are not allowed to do that.';
  if (code === '23514') return 'That value is not allowed.';
  if (code === 'P0001') return 'Slow down: too many messages in a minute.';
  return fallback;
}

export async function signUp(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = signUpInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({ email: parsed.data.email, password: parsed.data.password });
  if (error) return { ok: false, message: error.message };
  redirect('/profile');
}

export async function signIn(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = credentialsInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { ok: false, message: 'Wrong email or password.' };
  redirect('/discover');
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/');
}

export async function saveProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, userId } = await requireUser();
  const parsed = profileInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fieldErrors(parsed.error);
  const p = parsed.data;
  // Not an upsert: ON CONFLICT DO UPDATE needs UPDATE rights on every column sent (id, terms_version),
  // and users deliberately have no such rights. Insert once, then update only the editable columns.
  const fields = { display_name: p.displayName, birth_year: p.birthYear, city: p.city, bio: p.bio };
  const { data: existing } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle();
  const { error } = existing
    ? await supabase.from('profiles').update(fields).eq('id', userId)
    : await supabase.from('profiles').insert({ id: userId, ...fields, terms_version: TERMS_VERSION });
  if (error) return { ok: false, message: dbMessage(error.code, 'Could not save your profile.') };
  revalidatePath('/profile');
  return { ok: true, message: 'Profile saved.' };
}

export async function like(targetId: string): Promise<ActionState> {
  const { supabase, userId } = await requireUser();
  const id = uuid.safeParse(targetId);
  if (!id.success) return { ok: false, message: 'Unknown person.' };
  const { error } = await supabase.from('likes').insert({ liker_id: userId, likee_id: id.data });
  if (error && error.code !== '23505') return { ok: false, message: dbMessage(error.code, 'Could not like.') };
  // a returned like creates the match in the database (trigger); ask whether it happened
  const { data: match } = await supabase
    .from('matches')
    .select('conversation_id')
    .or(`and(user_a.eq.${userId},user_b.eq.${id.data}),and(user_a.eq.${id.data},user_b.eq.${userId})`)
    .maybeSingle();
  // no revalidatePath here: it would also re-render /discover and remove the card mid-click.
  // /matches is dynamic, so it is fresh on the next visit anyway.
  return { ok: true, message: match ? 'It is a match!' : 'Liked.' };
}

export type SentMessage = { id: number; client_id: string; sender_id: string; body: string; created_at: string };

export async function sendMessage(input: unknown): Promise<{ ok: true; row: SentMessage } | { ok: false; message: string }> {
  const { supabase, userId } = await requireUser();
  const parsed = messageInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: 'Message is empty or too long.' };
  const m = parsed.data;
  const { data, error } = await supabase
    .from('messages')
    .insert({ conversation_id: m.conversationId, sender_id: userId, client_id: m.clientId, body: m.body })
    .select('id, client_id, sender_id, body, created_at')
    .single();
  if (error?.code === '23505') {
    // a retry of a send that already landed: return the stored row instead of a duplicate
    const { data: existing } = await supabase
      .from('messages').select('id, client_id, sender_id, body, created_at')
      .eq('sender_id', userId).eq('client_id', m.clientId).single();
    if (existing) return { ok: true, row: existing };
  }
  if (error || !data) return { ok: false, message: dbMessage(error?.code, 'Not sent.') };
  return { ok: true, row: data };
}

export async function blockUser(targetId: string): Promise<ActionState> {
  const { supabase, userId } = await requireUser();
  const id = uuid.safeParse(targetId);
  if (!id.success || id.data === userId) return { ok: false, message: 'Unknown person.' };
  const { error } = await supabase.from('blocks').insert({ blocker_id: userId, blocked_id: id.data });
  if (error && error.code !== '23505') return { ok: false, message: dbMessage(error.code, 'Could not block.') };
  revalidatePath('/', 'layout');
  redirect('/matches?blocked=1');
}

export async function reportUser(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, userId } = await requireUser();
  const raw = Object.fromEntries(form);
  const parsed = reportInput.safeParse({
    ...raw,
    messageId: raw.messageId === '' ? undefined : raw.messageId,
    conversationId: raw.conversationId === '' ? undefined : raw.conversationId,
    alsoBlock: raw.alsoBlock === 'on',
  });
  if (!parsed.success) return fieldErrors(parsed.error);
  const r = parsed.data;
  const { error } = await supabase.from('reports').insert({
    reporter_id: userId, target_user_id: r.targetUserId, message_id: r.messageId ?? null, reason: r.reason, details: r.details,
  });
  if (error) return { ok: false, message: dbMessage(error.code, 'Could not send the report.') };
  if (r.alsoBlock) return blockUser(r.targetUserId);
  return { ok: true, message: 'Thank you. A moderator will look at it within 24 hours.' };
}

export async function moderate(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = moderateInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fieldErrors(parsed.error);
  const d = parsed.data;

  // remember the photo before moderate() clears it, so the file can be removed from storage too
  let photoPath: string | null = null;
  if (d.decision === 'remove_photo') {
    const { data: rep } = await supabase.from('reports').select('target_user_id').eq('id', d.reportId).single();
    if (rep) {
      const { data: prof } = await supabase.from('profiles').select('photo_path').eq('id', rep.target_user_id).single();
      photoPath = prof?.photo_path ?? null;
    }
  }

  const { error } = await supabase.rpc('moderate', { p_report_id: d.reportId, p_decision: d.decision, p_reason: d.reason });
  if (error) return { ok: false, message: error.message };
  if (photoPath) await supabase.storage.from('avatars').remove([photoPath]);
  revalidatePath('/admin');
  return { ok: true, message: 'Decision saved and logged.' };
}
