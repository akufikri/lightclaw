/**
 * LightClaw — Bot Agent store
 *
 * A "Bot Agent" is a named conversational identity that can be bound to a
 * channel (e.g. Telegram). Each agent has its own name, tone, and custom
 * instruction that override the global persona when active.
 *
 * Stored as JSON at ~/.lightclaw/bot_agents.json
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { CONFIG_DIR } from './config.js';
import type { PersonaConfig } from './persona.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BotAgent {
  id:            string;
  name:          string;                   // display name (e.g. "Ariya")
  description:   string;                   // one-line summary
  tone:          PersonaConfig['tone'];
  instruction:   string;                   // custom system instruction
  telegramToken: string;                   // Telegram @BotFather token (empty = not configured)
  createdAt:     string;
}

const AGENTS_FILE = join(CONFIG_DIR, 'bot_agents.json');

// ─── Read / Write ─────────────────────────────────────────────────────────────

function readAll(): BotAgent[] {
  if (!existsSync(AGENTS_FILE)) return [];
  try {
    return JSON.parse(readFileSync(AGENTS_FILE, 'utf-8')) as BotAgent[];
  } catch {
    return [];
  }
}

function writeAll(agents: BotAgent[]): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(AGENTS_FILE, JSON.stringify(agents, null, 2), 'utf-8');
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function listBotAgents(): BotAgent[] {
  return readAll();
}

export function getBotAgentById(id: string): BotAgent | null {
  return readAll().find((a) => a.id === id) ?? null;
}

export function createBotAgent(
  input: Omit<BotAgent, 'id' | 'createdAt'>,
): BotAgent {
  const agents = readAll();
  const agent: BotAgent = {
    ...input,
    id:        randomUUID(),
    createdAt: new Date().toISOString(),
  };
  agents.push(agent);
  writeAll(agents);
  return agent;
}

export function updateBotAgent(
  id: string,
  patch: Partial<Omit<BotAgent, 'id' | 'createdAt'>>,
): boolean {
  const agents = readAll();
  const idx = agents.findIndex((a) => a.id === id);
  if (idx === -1) return false;
  agents[idx] = { ...agents[idx]!, ...patch };
  writeAll(agents);
  return true;
}

export function deleteBotAgent(id: string): boolean {
  const agents = readAll();
  const filtered = agents.filter((a) => a.id !== id);
  if (filtered.length === agents.length) return false;
  writeAll(filtered);
  return true;
}
