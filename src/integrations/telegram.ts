/**
 * LightClaw — Telegram Bot Integration
 *
 * Setup:
 *   1. Create a bot via @BotFather → get token
 *   2. Set TELEGRAM_BOT_TOKEN in .env
 *   3. Run: npx tsx src/integrations/telegram.ts
 *
 * Usage: Send any message to the bot and it will be processed as a task.
 * Commands:
 *   /start  — welcome message
 *   /help   — usage instructions
 *   /clear  — clear your session history
 */
import 'dotenv/config';
import { Bot, type Context } from 'grammy';
import { runTask } from '../core/orchestrator.js';
import { createSession, deleteSession } from '../core/session.js';
import { createLogger } from '../core/logger.js';
import type { TaskResponse } from '../types/index.js';

const logger = createLogger('telegram_integration');

// ─── Bot setup ────────────────────────────────────────────────────────────────

const token = process.env['TELEGRAM_BOT_TOKEN'];
if (!token) {
  logger.error('TELEGRAM_BOT_TOKEN is not set');
  process.exit(1);
}

const bot = new Bot(token);

// ─── Per-user session map ─────────────────────────────────────────────────────

const userSessions = new Map<number, string>();

function getOrCreateSession(userId: number): string {
  const existing = userSessions.get(userId);
  if (existing) return existing;
  const sessionId = createSession();
  userSessions.set(userId, sessionId);
  return sessionId;
}

// ─── Response formatter ───────────────────────────────────────────────────────

function formatResponse(result: TaskResponse): string {
  const icon = result.status === 'success' ? '✅' : '❌';
  const statusLine = `${icon} *${result.status === 'success' ? 'Done' : 'Failed'}*`;
  const reasonLine = result.reason ? `\n${result.reason}` : '';

  return `${statusLine}${reasonLine}`;
}

// ─── Commands ─────────────────────────────────────────────────────────────────

bot.command('start', async (ctx: Context) => {
  await ctx.reply(
    [
      '🐾 *LightClaw* — Your lightweight AI agent!',
      '',
      "Send me any task and I'll plan, execute, and validate it for you.",
      '',
      'Examples:',
      '• `Calculate 15 * 8 + 20`',
      '• `What is 100 / 4?`',
      '• `Fetch data from https://jsonplaceholder.typicode.com/todos/1`',
      '',
      'Use /help for more info.',
    ].join('\n'),
    { parse_mode: 'Markdown' },
  );
});

bot.command('help', async (ctx: Context) => {
  await ctx.reply(
    [
      '*LightClaw Help*',
      '',
      'I process tasks through a 3-agent pipeline:',
      '🧠 *Planner* → breaks down your task',
      '⚙️ *Executor* → runs each step',
      '🔍 *Validator* → checks the result',
      '',
      '*Commands:*',
      '/start - Welcome message',
      '/help - This help',
      '/clear - Clear your session history',
      '',
      'Just send any message to run a task!',
    ].join('\n'),
    { parse_mode: 'Markdown' },
  );
});

bot.command('clear', async (ctx: Context) => {
  const userId = ctx.from?.id;
  if (userId !== undefined) {
    const sessionId = userSessions.get(userId);
    if (sessionId) {
      deleteSession(sessionId);
      userSessions.delete(userId);
    }
  }
  await ctx.reply('🗑️ Session cleared. Starting fresh.');
});

// ─── Main message handler ─────────────────────────────────────────────────────

bot.on('message:text', async (ctx: Context) => {
  const task = ctx.message?.text;
  const userId = ctx.from?.id;

  if (!task || !userId) return;

  logger.info('Telegram task received', { userId, task });

  // Send "processing" indicator
  await ctx.reply('🧠 Processing... please wait');

  const sessionId = getOrCreateSession(userId);
  const result = await runTask({ task, sessionId });

  const reply = formatResponse(result);
  await ctx.reply(reply, { parse_mode: 'Markdown' });

  logger.done('Telegram response sent', { userId, status: result.status });
});

// ─── Error handling ───────────────────────────────────────────────────────────

bot.catch((err) => {
  logger.error('Telegram bot error', {
    error: err instanceof Error ? err.message : String(err),
  });
});

// ─── Start ────────────────────────────────────────────────────────────────────

logger.info('Starting Telegram bot');
console.log('🐾 LightClaw Telegram bot starting...');

bot.start({
  onStart: (info) => {
    logger.info('Telegram bot running', { username: info.username });
    console.log(`✅ Bot @${info.username} is running`);
  },
});
