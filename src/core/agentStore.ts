/**
 * LightClaw — Scheduled Agent store (SQLite)
 * Persists named agents and their run history to ~/.lightclaw/history.db
 */
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_DIR } from './config.js';
import type { ScheduledAgent, AgentOutput } from '../types/index.js';

// ─── DB ───────────────────────────────────────────────────────────────────────

let _db: Database.Database | null = null;

function getDb(): Database.Database {
  if (_db) return _db;
  mkdirSync(CONFIG_DIR, { recursive: true });
  _db = new Database(join(CONFIG_DIR, 'history.db'));
  _db.exec(`
    CREATE TABLE IF NOT EXISTS scheduled_agents (
      id           TEXT    PRIMARY KEY,
      name         TEXT    NOT NULL UNIQUE,
      description  TEXT    NOT NULL DEFAULT '',
      schedule     TEXT    NOT NULL,
      task         TEXT    NOT NULL,
      output       TEXT    NOT NULL DEFAULT 'stdout',
      output_path  TEXT,
      webhook_url  TEXT,
      enabled      INTEGER NOT NULL DEFAULT 1,
      created_at   TEXT    NOT NULL,
      last_run_at  TEXT,
      last_status  TEXT,
      last_result  TEXT
    )
  `);
  return _db;
}

// ─── Row → type ───────────────────────────────────────────────────────────────

interface AgentRow {
  id: string;
  name: string;
  description: string;
  schedule: string;
  task: string;
  output: string;
  output_path: string | null;
  webhook_url: string | null;
  enabled: number;
  created_at: string;
  last_run_at: string | null;
  last_status: string | null;
  last_result: string | null;
}

function toAgent(row: AgentRow): ScheduledAgent {
  return {
    id:          row.id,
    name:        row.name,
    description: row.description,
    schedule:    row.schedule,
    task:        row.task,
    output:      row.output as AgentOutput,
    enabled:     row.enabled === 1,
    createdAt:   row.created_at,
    ...(row.output_path  ? { outputPath:  row.output_path }  : {}),
    ...(row.webhook_url  ? { webhookUrl:  row.webhook_url }  : {}),
    ...(row.last_run_at  ? { lastRunAt:   row.last_run_at }  : {}),
    ...(row.last_status  ? { lastStatus:  row.last_status as 'success' | 'failed' } : {}),
    ...(row.last_result  ? { lastResult:  row.last_result } : {}),
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function createAgent(input: Omit<ScheduledAgent, 'id' | 'createdAt'>): ScheduledAgent {
  const id  = randomUUID();
  const now = new Date().toISOString();
  getDb().prepare(`
    INSERT INTO scheduled_agents
      (id, name, description, schedule, task, output, output_path, webhook_url, enabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, input.name, input.description, input.schedule, input.task,
    input.output,
    input.outputPath  ?? null,
    input.webhookUrl  ?? null,
    input.enabled ? 1 : 0,
    now,
  );
  return { ...input, id, createdAt: now };
}

export function listAgents(): ScheduledAgent[] {
  return (getDb().prepare('SELECT * FROM scheduled_agents ORDER BY created_at DESC').all() as AgentRow[])
    .map(toAgent);
}

export function getAgentByName(name: string): ScheduledAgent | null {
  const row = getDb().prepare('SELECT * FROM scheduled_agents WHERE name = ?').get(name) as AgentRow | undefined;
  return row ? toAgent(row) : null;
}

export function getAgentById(id: string): ScheduledAgent | null {
  const row = getDb().prepare('SELECT * FROM scheduled_agents WHERE id = ?').get(id) as AgentRow | undefined;
  return row ? toAgent(row) : null;
}

export function updateAgent(id: string, patch: Partial<Omit<ScheduledAgent, 'id' | 'createdAt'>>): void {
  const fields: string[] = [];
  const values: unknown[] = [];

  if (patch.name        !== undefined) { fields.push('name = ?');        values.push(patch.name); }
  if (patch.description !== undefined) { fields.push('description = ?'); values.push(patch.description); }
  if (patch.schedule    !== undefined) { fields.push('schedule = ?');    values.push(patch.schedule); }
  if (patch.task        !== undefined) { fields.push('task = ?');        values.push(patch.task); }
  if (patch.output      !== undefined) { fields.push('output = ?');      values.push(patch.output); }
  if (patch.outputPath  !== undefined) { fields.push('output_path = ?'); values.push(patch.outputPath); }
  if (patch.webhookUrl  !== undefined) { fields.push('webhook_url = ?'); values.push(patch.webhookUrl); }
  if (patch.enabled     !== undefined) { fields.push('enabled = ?');     values.push(patch.enabled ? 1 : 0); }
  if (patch.lastRunAt   !== undefined) { fields.push('last_run_at = ?'); values.push(patch.lastRunAt); }
  if (patch.lastStatus  !== undefined) { fields.push('last_status = ?'); values.push(patch.lastStatus); }
  if (patch.lastResult  !== undefined) { fields.push('last_result = ?'); values.push(patch.lastResult); }

  if (fields.length === 0) return;
  values.push(id);
  getDb().prepare(`UPDATE scheduled_agents SET ${fields.join(', ')} WHERE id = ?`).run(...values);
}

export function deleteAgent(name: string): boolean {
  const info = getDb().prepare('DELETE FROM scheduled_agents WHERE name = ?').run(name);
  return info.changes > 0;
}

export function toggleAgent(name: string, enabled: boolean): boolean {
  const info = getDb().prepare('UPDATE scheduled_agents SET enabled = ? WHERE name = ?').run(enabled ? 1 : 0, name);
  return info.changes > 0;
}
