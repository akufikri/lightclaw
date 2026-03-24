/**
 * LightClaw — SQLite history store
 *
 * Persists every completed setup to ~/.lightclaw/history.db so configs
 * are never lost when re-running `lclaw setup`.
 */
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_DIR } from './config.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SetupRecord {
  id: number;
  createdAt: string;
  provider: string;
  model: string;
  baseUrl: string | null;
  apiKey: string | null;
  port: number;
  language: string;
}

// ─── DB singleton ─────────────────────────────────────────────────────────────

let _db: Database.Database | null = null;

function getDb(): Database.Database {
  if (_db) return _db;

  mkdirSync(CONFIG_DIR, { recursive: true });
  _db = new Database(join(CONFIG_DIR, 'history.db'));

  _db.exec(`
    CREATE TABLE IF NOT EXISTS setup_history (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT    NOT NULL,
      provider   TEXT    NOT NULL,
      model      TEXT    NOT NULL,
      base_url   TEXT,
      api_key    TEXT,
      port       INTEGER NOT NULL DEFAULT 3000,
      language   TEXT    NOT NULL DEFAULT 'en'
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id             TEXT    PRIMARY KEY,
      created_at     TEXT    NOT NULL,
      last_active_at TEXT    NOT NULL,
      turns          TEXT    NOT NULL DEFAULT '[]'
    );
  `);

  return _db;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function saveSetupToHistory(config: {
  provider: string;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  port: number;
  language: string;
}): void {
  getDb()
    .prepare(
      `INSERT INTO setup_history (created_at, provider, model, base_url, api_key, port, language)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      new Date().toISOString(),
      config.provider,
      config.model,
      config.baseUrl ?? null,
      config.apiKey ?? null,
      config.port,
      config.language,
    );
}

export function getSetupHistory(limit = 20): SetupRecord[] {
  return getDb()
    .prepare(
      `SELECT id,
              created_at AS createdAt,
              provider, model,
              base_url  AS baseUrl,
              api_key   AS apiKey,
              port, language
       FROM setup_history
       ORDER BY id DESC
       LIMIT ?`,
    )
    .all(limit) as SetupRecord[];
}

export function getSetupById(id: number): SetupRecord | null {
  return (
    (getDb()
      .prepare(
        `SELECT id,
                created_at AS createdAt,
                provider, model,
                base_url  AS baseUrl,
                api_key   AS apiKey,
                port, language
         FROM setup_history WHERE id = ?`,
      )
      .get(id) as SetupRecord | undefined) ?? null
  );
}

export function deleteSetupById(id: number): void {
  getDb().prepare('DELETE FROM setup_history WHERE id = ?').run(id);
}

export function countSetupHistory(): number {
  const row = getDb().prepare('SELECT COUNT(*) AS n FROM setup_history').get() as { n: number };
  return row.n;
}

// ─── Chat session persistence ─────────────────────────────────────────────────

export interface SessionRow {
  id: string;
  createdAt: string;
  lastActiveAt: string;
  turns: string; // JSON
}

export function upsertChatSession(id: string, turns: unknown[]): void {
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO chat_sessions (id, created_at, last_active_at, turns)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET last_active_at = excluded.last_active_at, turns = excluded.turns`,
    )
    .run(id, now, now, JSON.stringify(turns));
}

export function loadChatSession(id: string): SessionRow | null {
  const row = getDb()
    .prepare(
      `SELECT id,
              created_at     AS createdAt,
              last_active_at AS lastActiveAt,
              turns
       FROM chat_sessions WHERE id = ?`,
    )
    .get(id) as SessionRow | undefined;
  return row ?? null;
}

export function listChatSessions(limit = 20): SessionRow[] {
  return getDb()
    .prepare(
      `SELECT id,
              created_at     AS createdAt,
              last_active_at AS lastActiveAt,
              turns
       FROM chat_sessions
       ORDER BY last_active_at DESC
       LIMIT ?`,
    )
    .all(limit) as SessionRow[];
}
