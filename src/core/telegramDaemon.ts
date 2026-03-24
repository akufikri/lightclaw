/**
 * LightClaw — Per-agent Telegram background daemon manager
 *
 * Each BotAgent with a telegramToken gets its own background process.
 * PID:  ~/.lightclaw/telegram_<agentId>.pid
 * Log:  ~/.lightclaw/telegram_<agentId>.log
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_DIR } from './config.js';

// ─── Per-agent file paths ─────────────────────────────────────────────────────

export function telegramPidFile(agentId: string): string {
  return join(CONFIG_DIR, `telegram_${agentId}.pid`);
}

export function telegramLogFile(agentId: string): string {
  return join(CONFIG_DIR, `telegram_${agentId}.log`);
}

// ─── Process liveness ─────────────────────────────────────────────────────────

function isRunning(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function readPid(agentId: string): number | null {
  const file = telegramPidFile(agentId);
  if (!existsSync(file)) return null;
  try {
    const pid = parseInt(readFileSync(file, 'utf-8').trim(), 10);
    return isNaN(pid) ? null : pid;
  } catch { return null; }
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function agentBotStatus(agentId: string): 'running' | 'stopped' {
  const pid = readPid(agentId);
  if (pid === null) return 'stopped';
  return isRunning(pid) ? 'running' : 'stopped';
}

export function startAgentBot(
  agentId: string,
): { started: boolean; pid?: number; already?: boolean } {
  const existing = readPid(agentId);
  if (existing !== null && isRunning(existing)) {
    return { started: false, already: true, pid: existing };
  }

  const cliPath = join(fileURLToPath(import.meta.url), '..', '..', 'cli', 'index.js');
  mkdirSync(CONFIG_DIR, { recursive: true });

  const child = spawn(process.execPath, [cliPath, 'telegram', 'start', '--agent', agentId], {
    detached: true,
    stdio:    'ignore',
    env:      { ...process.env },
  });

  child.unref();

  const pid = child.pid;
  if (!pid) return { started: false };

  writeFileSync(telegramPidFile(agentId), String(pid), 'utf-8');
  return { started: true, pid };
}

export function stopAgentBot(agentId: string): { stopped: boolean; pid?: number } {
  const pidFile = telegramPidFile(agentId);
  const pid = readPid(agentId);
  if (pid === null || !isRunning(pid)) {
    if (existsSync(pidFile)) unlinkSync(pidFile);
    return { stopped: false };
  }
  try {
    process.kill(pid, 'SIGTERM');
    if (existsSync(pidFile)) unlinkSync(pidFile);
    return { stopped: true, pid };
  } catch {
    return { stopped: false, pid };
  }
}

// ─── Convenience: check if ANY agent bot is running ──────────────────────────

export function anyBotRunning(agentIds: string[]): boolean {
  return agentIds.some((id) => agentBotStatus(id) === 'running');
}

// ─── Legacy single-bot shims (kept for postinstall / old references) ──────────
// These are no-ops now; callers should migrate to per-agent functions.

/** @deprecated use agentBotStatus */
export function telegramDaemonStatus(): 'running' | 'stopped' {
  return 'stopped';
}
/** @deprecated use startAgentBot */
export function startTelegramDaemon(): { started: boolean } {
  return { started: false };
}
/** @deprecated use stopAgentBot */
export function stopTelegramDaemon(): { stopped: boolean } {
  return { stopped: false };
}
/** @deprecated */
export const TELEGRAM_LOG = join(CONFIG_DIR, 'telegram.log');
