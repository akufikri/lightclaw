/**
 * LightClaw — Skill store (SQLite)
 * Stores built-in skill toggles + custom skills from markdown/PDF files.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_DIR } from './config.js';
import type { Skill, SkillType } from '../types/index.js';

// ─── Built-in skill definitions ───────────────────────────────────────────────

export const BUILTIN_SKILLS: Omit<Skill, 'createdAt'>[] = [
  {
    id: 'builtin:browser',
    name: 'Browser Automation',
    description: 'Buka & kontrol browser secara otomatis (navigasi, klik, ketik, scroll)',
    type: 'builtin',
    enabled: false,
  },
  {
    id: 'builtin:fetch',
    name: 'Web Fetch',
    description: 'Ambil data dari URL eksternal / REST API',
    type: 'builtin',
    enabled: true,
  },
  {
    id: 'builtin:calculator',
    name: 'Kalkulator',
    description: 'Hitung ekspresi matematika (+, -, ×, ÷)',
    type: 'builtin',
    enabled: true,
  },
  {
    id: 'builtin:file',
    name: 'Baca File',
    description: 'Baca file dari folder ./data/ atau ./docs/',
    type: 'builtin',
    enabled: true,
  },
];

// ─── DB ───────────────────────────────────────────────────────────────────────

let _db: Database.Database | null = null;

function getDb(): Database.Database {
  if (_db) return _db;
  mkdirSync(CONFIG_DIR, { recursive: true });
  _db = new Database(join(CONFIG_DIR, 'history.db'));
  _db.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      id          TEXT    PRIMARY KEY,
      name        TEXT    NOT NULL,
      description TEXT    NOT NULL DEFAULT '',
      type        TEXT    NOT NULL DEFAULT 'custom',
      enabled     INTEGER NOT NULL DEFAULT 1,
      content     TEXT,
      file_path   TEXT,
      created_at  TEXT    NOT NULL
    )
  `);

  // Seed built-in skills if not already present
  const insert = _db.prepare(`
    INSERT OR IGNORE INTO skills (id, name, description, type, enabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();
  for (const s of BUILTIN_SKILLS) {
    insert.run(s.id, s.name, s.description, s.type, s.enabled ? 1 : 0, now);
  }

  return _db;
}

// ─── Row → type ───────────────────────────────────────────────────────────────

interface SkillRow {
  id: string;
  name: string;
  description: string;
  type: string;
  enabled: number;
  content: string | null;
  file_path: string | null;
  created_at: string;
}

function toSkill(r: SkillRow): Skill {
  return {
    id:          r.id,
    name:        r.name,
    description: r.description,
    type:        r.type as SkillType,
    enabled:     r.enabled === 1,
    createdAt:   r.created_at,
    ...(r.content   ? { content:  r.content }   : {}),
    ...(r.file_path ? { filePath: r.file_path }  : {}),
  };
}

// ─── File parsers ─────────────────────────────────────────────────────────────

async function extractText(filePath: string): Promise<string> {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.pdf') {
    const pdfMod = await import('pdf-parse') as unknown as { default: (buf: Buffer) => Promise<{ text: string }> };
    const pdfParse = pdfMod.default;
    const buf = readFileSync(filePath);
    const data = await pdfParse(buf);
    return data.text.trim();
  }
  // .md / .txt / any text file
  return readFileSync(filePath, 'utf-8').trim();
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function listSkills(): Skill[] {
  return (getDb().prepare('SELECT * FROM skills ORDER BY type DESC, name ASC').all() as SkillRow[])
    .map(toSkill);
}

export function getSkillById(id: string): Skill | null {
  const row = getDb().prepare('SELECT * FROM skills WHERE id = ?').get(id) as SkillRow | undefined;
  return row ? toSkill(row) : null;
}

export function toggleSkill(id: string, enabled: boolean): void {
  getDb().prepare('UPDATE skills SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
}

export async function addCustomSkill(input: {
  name: string;
  description: string;
  filePath?: string;
  content?: string;
}): Promise<Skill> {
  let content = input.content ?? '';
  if (input.filePath && !content) {
    content = await extractText(input.filePath);
  }

  const id  = `custom:${randomUUID()}`;
  const now = new Date().toISOString();

  getDb().prepare(`
    INSERT INTO skills (id, name, description, type, enabled, content, file_path, created_at)
    VALUES (?, ?, ?, 'custom', 1, ?, ?, ?)
  `).run(id, input.name, input.description, content, input.filePath ?? null, now);

  return {
    id, name: input.name, description: input.description,
    type: 'custom', enabled: true, content, createdAt: now,
    ...(input.filePath ? { filePath: input.filePath } : {}),
  };
}

export function deleteSkill(id: string): boolean {
  if (id.startsWith('builtin:')) return false; // protect built-ins
  const info = getDb().prepare('DELETE FROM skills WHERE id = ?').run(id);
  return info.changes > 0;
}

/** Returns content of all active custom skills, combined for prompt injection */
export function buildSkillsPrompt(): string {
  const skills = listSkills().filter((s) => s.enabled && s.type === 'custom' && s.content);
  if (skills.length === 0) return '';

  const parts = skills.map((s) =>
    `--- Skill: ${s.name} ---\n${s.description ? s.description + '\n' : ''}${s.content ?? ''}`
  );

  return `\n\n## Active Skills / Knowledge Base\nThe following knowledge has been loaded and should be used when relevant:\n\n${parts.join('\n\n')}`;
}

/** Returns whether a built-in skill is currently enabled */
export function isBuiltinEnabled(builtinId: string): boolean {
  const row = getDb()
    .prepare('SELECT enabled FROM skills WHERE id = ?')
    .get(`builtin:${builtinId}`) as { enabled: number } | undefined;
  return row?.enabled === 1;
}
