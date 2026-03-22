/**
 * LightClaw — WhatsApp Integration (Skeleton)
 *
 * Uses Baileys — the most popular open-source WhatsApp Web library.
 *
 * ─── Setup ────────────────────────────────────────────────────────────────────
 *   1. Install Baileys:
 *      npm install @whiskeysockets/baileys
 *
 *   2. Run this file:
 *      npx tsx src/integrations/whatsapp.ts
 *
 *   3. Scan the QR code shown in the terminal with your WhatsApp mobile app:
 *      WhatsApp → Linked Devices → Link a Device
 *
 *   4. The session is saved to ./data/whatsapp-session/ for future use.
 *      (No QR scan needed after first connection)
 *
 * ─── Environment variables ────────────────────────────────────────────────────
 *   WA_SESSION_DIR  — path to store session files (default: ./data/whatsapp-session)
 *   WA_OWNER_JID    — optional: your own WhatsApp JID to restrict who can use the bot
 *
 * ─── Security note ────────────────────────────────────────────────────────────
 *   Only respond to messages from known/trusted JIDs to prevent abuse.
 *   Set WA_OWNER_JID to your own number (e.g., 6281234567890@s.whatsapp.net)
 *   to restrict the bot to your own messages only.
 */

import 'dotenv/config';
import { createLogger } from '../core/logger.js';
import { runTask } from '../core/orchestrator.js';
import { createSession } from '../core/session.js';
import type { TaskResponse } from '../types/index.js';

const logger = createLogger('whatsapp_integration');

// ─── Config ───────────────────────────────────────────────────────────────────

const SESSION_DIR = process.env['WA_SESSION_DIR'] ?? './data/whatsapp-session';
const OWNER_JID = process.env['WA_OWNER_JID']; // Restrict to owner if set

// ─── Session registry ─────────────────────────────────────────────────────────

const userSessions = new Map<string, string>();

function getOrCreateSession(jid: string): string {
  const existing = userSessions.get(jid);
  if (existing) return existing;
  const sessionId = createSession();
  userSessions.set(jid, sessionId);
  return sessionId;
}

// ─── Response formatter ───────────────────────────────────────────────────────

function formatResponse(result: TaskResponse): string {
  const icon = result.status === 'success' ? '✅' : '❌';
  return `${icon} ${result.reason ?? (result.status === 'success' ? 'Task completed.' : 'Task failed.')}`;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function startWhatsAppBot(): Promise<void> {
  // ── Dynamic import: Baileys must be installed separately ──────────────────
  let makeWASocket: unknown;
  let useMultiFileAuthState: unknown;
  let DisconnectReason: unknown;
  let Boom: unknown;

  try {
    const baileys = await import('@whiskeysockets/baileys' as string);
    makeWASocket = (baileys as Record<string, unknown>)['default'] ?? (baileys as Record<string, unknown>)['makeWASocket'];
    useMultiFileAuthState = (baileys as Record<string, unknown>)['useMultiFileAuthState'];
    DisconnectReason = (baileys as Record<string, unknown>)['DisconnectReason'];

    const boomLib = await import('@hapi/boom' as string);
    Boom = (boomLib as Record<string, unknown>)['Boom'];
  } catch {
    logger.error('Baileys not installed. Run: npm install @whiskeysockets/baileys @hapi/boom');
    console.error('\n❌  Baileys not installed.\n   Run: npm install @whiskeysockets/baileys @hapi/boom\n');
    process.exit(1);
  }

  const { state, saveCreds } = await (useMultiFileAuthState as (dir: string) => Promise<{
    state: unknown;
    saveCreds: () => Promise<void>;
  }>)(SESSION_DIR);

  const sock = (makeWASocket as (opts: unknown) => unknown)({
    auth: state,
    printQRInTerminal: true,
    logger: { level: 'silent' } as unknown,
  });

  const socket = sock as {
    ev: {
      on: (event: string, handler: (...args: unknown[]) => unknown) => void;
    };
    sendMessage: (jid: string, content: { text: string }) => Promise<void>;
  };

  // ── Save credentials on update ────────────────────────────────────────────
  socket.ev.on('creds.update', saveCreds);

  // ── Connection state ──────────────────────────────────────────────────────
  socket.ev.on('connection.update', (update: unknown) => {
    const upd = update as { connection?: string; lastDisconnect?: { error?: unknown }; qr?: string };

    if (upd.qr) {
      console.log('\n📱 Scan this QR code with WhatsApp → Linked Devices → Link a Device\n');
    }

    if (upd.connection === 'open') {
      logger.info('WhatsApp connected');
      console.log('✅ WhatsApp connected!\n');
    }

    if (upd.connection === 'close') {
      const error = upd.lastDisconnect?.error;
      const shouldReconnect =
        Boom && error instanceof (Boom as new (...a: unknown[]) => unknown)
          ? (error as { output?: { statusCode?: number } }).output?.statusCode !==
            (DisconnectReason as Record<string, number>)['loggedOut']
          : true;

      logger.warn('WhatsApp disconnected', { shouldReconnect });
      if (shouldReconnect) {
        logger.info('Reconnecting...');
        void startWhatsAppBot();
      } else {
        logger.error('WhatsApp logged out — delete session and re-scan QR');
        process.exit(1);
      }
    }
  });

  // ── Message handler ───────────────────────────────────────────────────────
  socket.ev.on('messages.upsert', async (upsert: unknown) => {
    const { messages, type } = upsert as {
      messages: Array<{
        key: { remoteJid?: string; fromMe?: boolean };
        message?: { conversation?: string; extendedTextMessage?: { text?: string } };
      }>;
      type: string;
    };

    if (type !== 'notify') return;

    for (const msg of messages) {
      // Skip outgoing messages
      if (msg.key.fromMe) continue;

      const jid = msg.key.remoteJid;
      if (!jid) continue;

      // Restrict to owner if configured (security)
      if (OWNER_JID && jid !== OWNER_JID) {
        logger.warn('Blocked message from unknown JID', { jid });
        continue;
      }

      const text =
        msg.message?.conversation ?? msg.message?.extendedTextMessage?.text ?? '';

      if (!text.trim()) continue;

      logger.info('WhatsApp task received', { jid, task: text });

      const sessionId = getOrCreateSession(jid);
      const result = await runTask({ task: text, sessionId });

      await socket.sendMessage(jid, { text: formatResponse(result) });
      logger.done('WhatsApp response sent', { jid, status: result.status });
    }
  });
}

logger.info('Starting WhatsApp bot');
console.log('🐾 LightClaw WhatsApp bot starting...');
void startWhatsAppBot();
