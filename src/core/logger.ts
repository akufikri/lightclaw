import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import type { LogEntry, LogLevel } from '../types/index.js';

const LOG_FILE = './data/logs.json';

function ensureDataDir(): void {
  mkdirSync('./data', { recursive: true });
}

function writeEntry(entry: LogEntry): void {
  // In CLI / interactive mode (LCLAW_SILENT=1) suppress stdout — write to file only.
  // The API server (no flag) keeps full JSON stdout for log aggregation.
  if (!process.env['LCLAW_SILENT']) {
    process.stdout.write(JSON.stringify(entry) + '\n');
  }

  // Best-effort write to file — never throw
  try {
    ensureDataDir();
    appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
  } catch {
    // Logging must not break the application
  }
}

export interface Logger {
  readonly correlationId: string;
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
  done(message: string, data?: Record<string, unknown>): void;
}

export function createLogger(operation: string, correlationId?: string): Logger {
  const id = correlationId ?? randomUUID();
  const startMs = Date.now();

  function log(level: LogLevel, message: string, data?: Record<string, unknown>): void {
    writeEntry({
      timestamp: new Date().toISOString(),
      correlationId: id,
      level,
      operation,
      message,
      ...(data !== undefined ? { data } : {}),
    });
  }

  return {
    correlationId: id,
    debug: (msg, data) => log('debug', msg, data),
    info: (msg, data) => log('info', msg, data),
    warn: (msg, data) => log('warn', msg, data),
    error: (msg, data) => log('error', msg, data),
    done(message: string, data?: Record<string, unknown>): void {
      writeEntry({
        timestamp: new Date().toISOString(),
        correlationId: id,
        level: 'info',
        operation,
        message,
        durationMs: Date.now() - startMs,
        ...(data !== undefined ? { data } : {}),
      });
    },
  };
}
