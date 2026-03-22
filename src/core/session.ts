import { randomUUID } from 'node:crypto';
import type { Session, ConversationTurn } from '../types/index.js';

// In-process session store (cleared on restart — intentional for MVP)
const sessions = new Map<string, Session>();

const MAX_HISTORY_TURNS = 10;

export function createSession(): string {
  const id = randomUUID();
  const now = new Date().toISOString();
  sessions.set(id, { id, turns: [], createdAt: now, lastActiveAt: now });
  return id;
}

export function getSession(sessionId: string): Session | undefined {
  return sessions.get(sessionId);
}

export function appendToSession(
  sessionId: string,
  role: ConversationTurn['role'],
  content: string,
): void {
  const session = sessions.get(sessionId);
  if (!session) return;

  const turn: ConversationTurn = { role, content, timestamp: new Date().toISOString() };

  // Keep only the last N turns to avoid bloating the context
  const turns = [...session.turns, turn].slice(-MAX_HISTORY_TURNS);
  sessions.set(sessionId, { ...session, turns, lastActiveAt: new Date().toISOString() });
}

export function formatHistoryForPrompt(sessionId: string): string {
  const session = sessions.get(sessionId);
  if (!session || session.turns.length === 0) return '';

  const lines = session.turns.map((t) => {
    const speaker = t.role === 'user' ? 'User' : 'Assistant';
    return `${speaker}: ${t.content}`;
  });

  return `\nRecent conversation history:\n${lines.join('\n')}\n`;
}

export function deleteSession(sessionId: string): void {
  sessions.delete(sessionId);
}
