import { createStore } from 'zustand';

// UI state only (file 23): the database stays the source of truth. The store holds what the screen
// needs between server round-trips: optimistic "sending" bubbles keyed by client id, and which
// message the report dialog is about. One store per open chat (created in a component, never global).

export type ChatMessage = {
  id: number | null;           // null while sending
  clientId: string;
  senderId: string;
  body: string;
  createdAt: string;
  state: 'sent' | 'sending' | 'failed';
};

export type ChatState = {
  messages: ChatMessage[];
  reportingMessageId: number | null;
  addPending: (m: Omit<ChatMessage, 'id' | 'state'>) => void;
  markFailed: (clientId: string) => void;
  /** merge rows from the server, de-duplicated by id and by client id, kept in id order */
  merge: (rows: { id: number; client_id: string; sender_id: string; body: string; created_at: string }[]) => void;
  openReport: (messageId: number | null) => void;
  lastId: () => number;
};

export function createChatStore(initial: ChatMessage[]) {
  return createStore<ChatState>()((set, get) => ({
    messages: initial,
    reportingMessageId: null,
    addPending: (m) => set((s) => ({ messages: [...s.messages, { ...m, id: null, state: 'sending' }] })),
    markFailed: (clientId) =>
      set((s) => ({ messages: s.messages.map((m) => (m.clientId === clientId ? { ...m, state: 'failed' } : m)) })),
    merge: (rows) =>
      set((s) => {
        const byClient = new Map(s.messages.map((m) => [m.clientId, m]));
        for (const r of rows) {
          byClient.set(r.client_id, {
            id: r.id, clientId: r.client_id, senderId: r.sender_id, body: r.body, createdAt: r.created_at, state: 'sent',
          });
        }
        const all = [...byClient.values()];
        all.sort((a, b) => (a.id ?? Number.MAX_SAFE_INTEGER) - (b.id ?? Number.MAX_SAFE_INTEGER));
        return { messages: all };
      }),
    openReport: (messageId) => set({ reportingMessageId: messageId }),
    lastId: () => get().messages.reduce((max, m) => Math.max(max, m.id ?? 0), 0),
  }));
}
