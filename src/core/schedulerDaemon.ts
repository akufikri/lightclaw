/**
 * LightClaw — Scheduler background daemon manager
 * Spawns `lclaw daemon start` as a detached child process.
 * PID is stored at ~/.lightclaw/daemon.pid for lifecycle management.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_DIR } from './config.js';

const PID_FILE = join(CONFIG_DIR, 'daemon.pid');

// ─── Check if a process is running ───────────────────────────────────────────

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// ─── Read PID ─────────────────────────────────────────────────────────────────

export function readSchedulerPid(): number | null {
  if (!existsSync(PID_FILE)) return null;
  try {
    const pid = parseInt(readFileSync(PID_FILE, 'utf-8').trim(), 10);
    return isNaN(pid) ? null : pid;
  } catch {
    return null;
  }
}

// ─── Status ───────────────────────────────────────────────────────────────────

export function schedulerDaemonStatus(): 'running' | 'stopped' {
  const pid = readSchedulerPid();
  if (pid === null) return 'stopped';
  return isRunning(pid) ? 'running' : 'stopped';
}

// ─── Start ────────────────────────────────────────────────────────────────────

export function startSchedulerDaemon(): { started: boolean; pid?: number; already?: boolean } {
  const existing = readSchedulerPid();
  if (existing !== null && isRunning(existing)) {
    return { started: false, already: true, pid: existing };
  }

  const cliPath = join(fileURLToPath(import.meta.url), '..', '..', 'cli', 'index.js');

  const child = spawn(process.execPath, [cliPath, 'daemon', 'start'], {
    detached: true,
    stdio:    'ignore',
    env:      { ...process.env },
  });

  child.unref();

  const pid = child.pid;
  if (!pid) return { started: false };

  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(PID_FILE, String(pid), 'utf-8');

  return { started: true, pid };
}

// ─── Stop ─────────────────────────────────────────────────────────────────────

export function stopSchedulerDaemon(): { stopped: boolean; pid?: number } {
  const pid = readSchedulerPid();
  if (pid === null || !isRunning(pid)) {
    if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
    return { stopped: false };
  }

  try {
    process.kill(pid, 'SIGTERM');
    if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
    return { stopped: true, pid };
  } catch {
    return { stopped: false, pid };
  }
}
