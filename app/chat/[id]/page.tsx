import { notFound } from 'next/navigation';
import { ChatRoom } from '@/components/ChatRoom';
import { requireUser } from '@/lib/auth';
import { signedPhotoUrls } from '@/lib/photos';
import { uuid } from '@/lib/schemas';

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, userId } = await requireUser();
  const id = uuid.safeParse((await params).id);
  if (!id.success) notFound();

  // If RLS hides the conversation (not a member, or a block on either side), it does not exist for you.
  const { data: members } = await supabase.from('conversation_members').select('user_id').eq('conversation_id', id.data);
  const peerId = members?.find((m) => m.user_id !== userId)?.user_id;
  if (!members?.some((m) => m.user_id === userId) || !peerId) notFound();

  const [{ data: peer }, { data: rows }] = await Promise.all([
    supabase.from('profiles').select('id, display_name, photo_path').eq('id', peerId).single(),
    supabase.from('messages').select('id, client_id, sender_id, body, created_at')
      .eq('conversation_id', id.data).order('id', { ascending: false }).limit(50),
  ]);
  if (!peer) notFound();
  const urls = await signedPhotoUrls(supabase, [peer.photo_path]);

  return (
    <ChatRoom
      conversationId={id.data}
      me={userId}
      peer={{ id: peer.id, name: peer.display_name, photoUrl: peer.photo_path ? urls.get(peer.photo_path) ?? null : null }}
      initial={(rows ?? []).reverse().map((r) => ({
        id: r.id, clientId: r.client_id, senderId: r.sender_id, body: r.body, createdAt: r.created_at, state: 'sent' as const,
      }))}
    />
  );
}
