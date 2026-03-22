import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import type { MemoryEntry } from '../types/index.js';

const MEMORY_FILE = './data/memory.json';
const MAX_LONG_TERM_ENTRIES = 1000;

// ─── Short-term (in-process) ──────────────────────────────────────────────────

const shortTermStore = new Map<string, unknown>();

export function setShortTerm(key: string, value: unknown): void {
  shortTermStore.set(key, value);
}

export function getShortTerm(key: string): unknown {
  return shortTermStore.get(key);
}

export function clearShortTerm(): void {
  shortTermStore.clear();
}

// ─── Long-term (file-backed JSON) ─────────────────────────────────────────────

function ensureDataDir(): void {
  mkdirSync('./data', { recursive: true });
}

function loadEntries(): MemoryEntry[] {
  try {
    const raw = readFileSync(MEMORY_FILE, 'utf-8');
    return JSON.parse(raw) as MemoryEntry[];
  } catch {
    return [];
  }
}

function persistEntries(entries: readonly MemoryEntry[]): void {
  ensureDataDir();
  writeFileSync(MEMORY_FILE, JSON.stringify(entries, null, 2), 'utf-8');
}

export function appendLongTerm(entry: MemoryEntry): void {
  const entries = loadEntries();
  entries.push(entry);
  // Rolling window — keep only the latest N entries
  const trimmed = entries.slice(-MAX_LONG_TERM_ENTRIES);
  persistEntries(trimmed);
}

export function getRecentMemory(limit = 5): readonly MemoryEntry[] {
  const entries = loadEntries();
  return entries.slice(-limit);
}
