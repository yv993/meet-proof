import Link from 'next/link';

export default function ChatNotFound() {
  return (
    <section data-testid="chat-gone">
      <h1>This chat is not available</h1>
      <p className="muted">It may have ended because one of you blocked the other. <Link href="/matches">Back to matches</Link></p>
    </section>
  );
}
