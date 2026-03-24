import { randomUUID } from 'node:crypto';
import type { Session, ConversationTurn } from '../types/index.js';
import { upsertChatSession, loadChatSession } from './db.js';

// In-process session cache
const sessions = new Map<string, Session>();

const MAX_HISTORY_TURNS = 20;

export function createSession(): string {
  const id = randomUUID();
  const now = new Date().toISOString();
  const session: Session = { id, turns: [], createdAt: now, lastActiveAt: now };
  sessions.set(id, session);
  upsertChatSession(id, []);
  return id;
}

export function resumeSession(sessionId: string): Session | null {
  // Check in-process cache first
  const cached = sessions.get(sessionId);
  if (cached) return cached;

  // Load from DB
  const row = loadChatSession(sessionId);
  if (!row) return null;

  let turns: ConversationTurn[] = [];
  try { turns = JSON.parse(row.turns) as ConversationTurn[]; } catch { /* ignore */ }

  const session: Session = {
    id: row.id,
    turns,
    createdAt: row.createdAt,
    lastActiveAt: row.lastActiveAt,
  };
  sessions.set(sessionId, session);
  return session;
}

export function getSession(sessionId: string): Session | undefined {
  return sessions.get(sessionId) ?? resumeSession(sessionId) ?? undefined;
}

export function appendToSession(
  sessionId: string,
  role: ConversationTurn['role'],
  content: string,
): void {
  const session = sessions.get(sessionId);
  if (!session) return;

  const turn: ConversationTurn = { role, content, timestamp: new Date().toISOString() };
  const turns = [...session.turns, turn].slice(-MAX_HISTORY_TURNS);
  const updated: Session = { ...session, turns, lastActiveAt: new Date().toISOString() };
  sessions.set(sessionId, updated);

  // Persist every turn to DB
  upsertChatSession(sessionId, turns);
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
