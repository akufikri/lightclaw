/**
 * LightClaw — Telegram Bot Integration
 *
 * Token is stored in ~/.lightclaw/config.json (via `lclaw telegram setup`).
 * Start with: lclaw telegram start
 * Logs written to:  ~/.lightclaw/telegram.log
 */
import { Bot, type Context, type BotError } from 'grammy';
import { runTask } from '../core/orchestrator.js';
import { createSession, deleteSession } from '../core/session.js';
import { listSkills } from '../core/skillStore.js';
import { createLogger } from '../core/logger.js';
import type { TaskResponse } from '../types/index.js';

const logger = createLogger('telegram_bot');

// ─── TASK TIMEOUT (ms) ────────────────────────────────────────────────────────
const TASK_TIMEOUT_MS = 90_000;

// ─── Config from env (set by runTelegramStart) ────────────────────────────────

function getToken(): string {
  const t = process.env['TELEGRAM_BOT_TOKEN'];
  if (!t) throw new Error('TELEGRAM_BOT_TOKEN not set — run: lclaw telegram setup');
  return t;
}

function getAllowedIds(): Set<number> {
  const raw = process.env['TELEGRAM_ALLOWED_IDS'];
  if (!raw) return new Set();
  return new Set(raw.split(',').map(Number).filter(Boolean));
}

// ─── HTML helpers (safer than MarkdownV2) ────────────────────────────────────

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function bold(s: string)  { return `<b>${esc(s)}</b>`; }
function code(s: string)  { return `<code>${esc(s)}</code>`; }

// ─── Per-user session map ─────────────────────────────────────────────────────

const userSessions = new Map<number, string>();

function getOrCreateSession(userId: number): string {
  const existing = userSessions.get(userId);
  if (existing) return existing;
  const sessionId = createSession();
  userSessions.set(userId, sessionId);
  return sessionId;
}

// ─── Message splitter (Telegram max 4096 chars) ───────────────────────────────

function splitMessage(text: string, maxLen = 4000): string[] {
  if (text.length <= maxLen) return [text];
  const parts: string[] = [];
  let remaining = text;
  while (remaining.length > maxLen) {
    const chunk   = remaining.slice(0, maxLen);
    const breakAt = chunk.lastIndexOf('\n');
    const cut     = breakAt > maxLen * 0.6 ? breakAt : maxLen;
    parts.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).trimStart();
  }
  if (remaining.length > 0) parts.push(remaining);
  return parts;
}

// ─── Run task with timeout ────────────────────────────────────────────────────

async function runTaskWithTimeout(
  task: string,
  sessionId: string,
): Promise<TaskResponse> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TASK_TIMEOUT_MS);
  try {
    return await runTask({ task, sessionId }, undefined, ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
}

// ─── Strip leading status emoji the LLM sometimes injects ────────────────────
// Uses Unicode property \p{Emoji_Presentation} to cover all emoji variants
// including ✅ ❌ ⚠️ ✔️ ℹ️ and their variation selectors.

function stripLeadingEmoji(s: string): string {
  // Strip one or more leading emoji (with optional variation selector) + trailing spaces
  return s.replace(/^(?:\p{Emoji_Presentation}\uFE0F?\s*)+/u, '');
}

// ─── Format response (plain text — no HTML needed for result body) ────────────

function formatResponse(result: TaskResponse): string {
  const body = result.reason ?? (result.status === 'success' ? 'Selesai.' : 'Terjadi kesalahan.');
  return stripLeadingEmoji(body);
}

// ─── Access guard ─────────────────────────────────────────────────────────────

function isAllowed(userId: number): boolean {
  const allowed = getAllowedIds();
  return allowed.size === 0 || allowed.has(userId);
}

// ─── Safe reply (fallback to plain text if HTML parse fails) ─────────────────

async function safeReply(ctx: Context, html: string): Promise<void> {
  try {
    await ctx.reply(html, { parse_mode: 'HTML' });
  } catch {
    // Strip tags and retry as plain text
    const plain = html.replace(/<[^>]+>/g, '');
    await ctx.reply(plain).catch(() => {});
  }
}

// ─── Edit a message, fallback to new reply ────────────────────────────────────

async function editOrReply(
  ctx: Context,
  msgId: number,
  text: string,
): Promise<void> {
  try {
    await ctx.api.editMessageText(ctx.chat!.id, msgId, text);
  } catch (e: unknown) {
    // Ignore "message is not modified" (same content) — not a real error
    const errMsg = e instanceof Error ? e.message : String(e);
    if (errMsg.includes('message is not modified')) return;
    // Fallback: send as new reply
    await ctx.reply(text).catch(() => {});
  }
}

// ─── Typing indicator (fire-and-forget loop) ──────────────────────────────────

function startTyping(ctx: Context): () => void {
  let active = true;
  const loop = async () => {
    while (active) {
      await ctx.replyWithChatAction('typing').catch(() => {});
      await new Promise((r) => setTimeout(r, 4500));
    }
  };
  loop().catch(() => {});
  return () => { active = false; };
}

// ─── Bot factory ─────────────────────────────────────────────────────────────

function buildBot(): Bot {
  const bot = new Bot(getToken());

  // /start
  bot.command('start', async (ctx: Context) => {
    await safeReply(ctx, [
      `🐾 ${bold('LightClaw')} — AI Agent siap membantu!`,
      '',
      'Kirim tugas apa saja dan saya akan plan, execute, dan validate hasilnya.',
      '',
      bold('Contoh:'),
      `• ${code('Hitung 15 × 8 + 20')}`,
      `• ${code('Ambil data dari https://jsonplaceholder.typicode.com/todos/1')}`,
      `• ${code('Carikan produk termurah di Tokopedia')}`,
      '',
      'Gunakan /help untuk info lebih lanjut.',
    ].join('\n'));
  });

  // /help
  bot.command('help', async (ctx: Context) => {
    await safeReply(ctx, [
      bold('LightClaw Help'),
      '',
      'Pipeline 3-agent:',
      `🧠 ${bold('Planner')} → buat rencana langkah`,
      `⚙️ ${bold('Executor')} → jalankan setiap langkah`,
      `🔍 ${bold('Validator')} → verifikasi hasil`,
      '',
      bold('Commands:'),
      '/start — Selamat datang',
      '/help — Bantuan ini',
      '/clear — Hapus riwayat sesi',
      '/skills — Lihat skills aktif',
      '/status — Info bot',
      '',
      'Kirim pesan apa saja untuk menjalankan tugas!',
    ].join('\n'));
  });

  // /clear
  bot.command('clear', async (ctx: Context) => {
    const userId = ctx.from?.id;
    if (userId !== undefined) {
      const sessionId = userSessions.get(userId);
      if (sessionId) { deleteSession(sessionId); userSessions.delete(userId); }
    }
    await ctx.reply('🗑 Sesi dihapus. Mulai dari awal.');
  });

  // /skills
  bot.command('skills', async (ctx: Context) => {
    const skills = listSkills().filter((s) => s.enabled);
    if (skills.length === 0) {
      await ctx.reply('Tidak ada skill aktif saat ini.');
      return;
    }
    const lines = skills.map((s) => `• ${bold(esc(s.name))} — ${esc(s.description)}`);
    await safeReply(ctx, `${bold('Skills Aktif:')}\n\n${lines.join('\n')}`);
  });

  // /status
  bot.command('status', async (ctx: Context) => {
    const mem    = process.memoryUsage();
    const mb     = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
    const agentName = process.env['BOT_AGENT_NAME'] ?? 'LightClaw';
    await safeReply(ctx, [
      bold(`${agentName} — Status`),
      '',
      'Status: Running',
      `Memori: ${mb(mem.heapUsed)} / ${mb(mem.heapTotal)}`,
      `Sesi aktif: ${userSessions.size}`,
      `Timeout: ${TASK_TIMEOUT_MS / 1000}s per task`,
    ].join('\n'));
  });

  // /commands — daftar semua perintah
  bot.command('commands', async (ctx: Context) => {
    const agentName = process.env['BOT_AGENT_NAME'] ?? 'LightClaw';
    await safeReply(ctx, [
      bold(`Perintah ${agentName}`),
      '',
      '/start — Salam pembuka',
      '/help — Bantuan lengkap',
      '/commands — Daftar perintah ini',
      '/skill [nama] — Jalankan skill berdasarkan nama',
      '/skills — Lihat semua skill yang aktif',
      '/status — Status bot & memori',
      '/clear — Hapus riwayat sesi saat ini',
    ].join('\n'));
  });

  // /skill [nama] — jalankan skill tertentu
  bot.command('skill', async (ctx: Context) => {
    const userId = ctx.from?.id;
    if (!userId || !isAllowed(userId)) {
      await ctx.reply('Akses tidak diizinkan.');
      return;
    }

    const skillName = ctx.message?.text?.replace(/^\/skill\s*/i, '').trim();
    if (!skillName) {
      const skills = listSkills().filter((s) => s.enabled);
      if (skills.length === 0) {
        await ctx.reply('Belum ada skill aktif. Tambahkan via lclaw skills.');
        return;
      }
      const lines = skills.map((s) => `• ${esc(s.name)}`);
      await safeReply(ctx, `${bold('Pilih skill:')} kirim /skill [nama]\n\n${lines.join('\n')}`);
      return;
    }

    const found = listSkills().find(
      (s) => s.enabled && s.name.toLowerCase() === skillName.toLowerCase(),
    );
    if (!found) {
      await ctx.reply(`Skill "${esc(skillName)}" tidak ditemukan atau tidak aktif.`);
      return;
    }

    logger.info('Skill invoked via command', { userId, skill: found.name });
    const stopTyping = startTyping(ctx);
    let thinkingMsgId: number | null = null;
    try {
      const msg = await ctx.reply(`Menjalankan skill: ${esc(found.name)}…`);
      thinkingMsgId = msg.message_id;
    } catch { /* ignore */ }

    const sessionId = getOrCreateSession(userId);
    try {
      const task   = `Jalankan skill "${found.name}": ${found.description}`;
      const result = await runTaskWithTimeout(task, sessionId);
      const reply  = formatResponse(result);
      stopTyping();
      if (thinkingMsgId !== null) {
        await editOrReply(ctx, thinkingMsgId, reply);
      } else {
        await ctx.reply(reply).catch(() => {});
      }
    } catch (err) {
      stopTyping();
      const msg = `Gagal menjalankan skill: ${err instanceof Error ? err.message : String(err)}`;
      if (thinkingMsgId !== null) await editOrReply(ctx, thinkingMsgId, msg);
      else await ctx.reply(msg).catch(() => {});
    }
  });

  // ── Main message handler ────────────────────────────────────────────────────
  bot.on('message:text', async (ctx: Context) => {
    const task   = ctx.message?.text;
    const userId = ctx.from?.id;

    if (!task || !userId) return;
    if (task.startsWith('/')) return;  // commands handled above

    if (!isAllowed(userId)) {
      await ctx.reply('⛔ Akses tidak diizinkan.');
      logger.warn('Unauthorized Telegram user', { userId });
      return;
    }

    logger.info('Telegram task received', { userId, task });

    // 1. Start typing indicator immediately (before any async work)
    const stopTyping = startTyping(ctx);

    // 2. Reply with "thinking" placeholder so user sees instant feedback
    let thinkingMsgId: number | null = null;
    try {
      const msg = await ctx.reply('⏳ Sedang memproses…');
      thinkingMsgId = msg.message_id;
    } catch { /* ignore — will still try to send result */ }

    // 3. Run task with timeout
    const sessionId = getOrCreateSession(userId);
    try {
      const result  = await runTaskWithTimeout(task, sessionId);
      const reply   = formatResponse(result);
      const parts   = splitMessage(reply);

      stopTyping();

      if (thinkingMsgId !== null && parts.length === 1 && parts[0]) {
        // Edit the "thinking" message in place → cleaner UI
        await editOrReply(ctx, thinkingMsgId, parts[0]);
      } else {
        // Multi-part or no thinking message — just send replies
        if (thinkingMsgId !== null) {
          await ctx.api.deleteMessage(ctx.chat!.id, thinkingMsgId).catch(() => {});
        }
        for (const part of parts) {
          await ctx.reply(part).catch(() => {});
        }
      }

      logger.done('Telegram response sent', { userId, status: result.status });
    } catch (err) {
      stopTyping();
      const isAbort = (err as { name?: string }).name === 'AbortError';
      const msg = isAbort
        ? `⏱ Timeout — task melebihi ${TASK_TIMEOUT_MS / 1000}s. Coba tugas yang lebih sederhana.`
        : `❌ Error: ${err instanceof Error ? err.message : String(err)}`;

      logger.error('Task error', { userId, error: msg });

      if (thinkingMsgId !== null) {
        await editOrReply(ctx, thinkingMsgId, msg);
      } else {
        await ctx.reply(msg).catch(() => {});
      }
    }
  });

  // ── Error handler ───────────────────────────────────────────────────────────
  bot.catch((botErr: BotError) => {
    const msg = botErr.error instanceof Error ? botErr.error.message : String(botErr.error);
    logger.error('Telegram bot error', { error: msg });
    process.stderr.write(`[telegram] ERROR: ${msg}\n`);
    // Reply to the user so they don't see grammy's generic "An internal error occurred"
    botErr.ctx.reply('Terjadi kesalahan internal. Coba beberapa saat lagi.').catch(() => {});
  });

  return bot;
}

// ─── Public start function ────────────────────────────────────────────────────

export async function startTelegramBot(): Promise<void> {
  const bot = buildBot();

  process.on('SIGINT',  () => { bot.stop(); process.exit(0); });
  process.on('SIGTERM', () => { bot.stop(); process.exit(0); });

  logger.info('Starting Telegram bot');
  process.stdout.write('\n  🐾 LightClaw Telegram Bot starting…\n\n');

  await bot.start({
    onStart: async (info) => {
      logger.info('Telegram bot running', { username: info.username });
      process.stdout.write(`  ✅  Bot @${info.username} is running\n\n`);

      // Register command menu so "/" shows the list in Telegram clients
      const agentName = process.env['BOT_AGENT_NAME'] ?? 'LightClaw';
      await bot.api.setMyCommands([
        { command: 'start',    description: `Salam pembuka dari ${agentName}` },
        { command: 'help',     description: 'Tampilkan bantuan & cara penggunaan' },
        { command: 'commands', description: 'Daftar semua perintah yang tersedia' },
        { command: 'skill',    description: 'Jalankan skill berdasarkan nama' },
        { command: 'skills',   description: 'Lihat semua skill yang aktif' },
        { command: 'status',   description: 'Status bot, memori & sesi aktif' },
        { command: 'clear',    description: 'Hapus riwayat sesi chat saat ini' },
      ]).catch((e) => {
        logger.warn('setMyCommands failed', { error: e instanceof Error ? e.message : String(e) });
      });
    },
  });
}
