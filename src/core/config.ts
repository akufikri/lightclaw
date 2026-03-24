import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { setLang, type Lang } from './i18n.js';

// ─── Schema ───────────────────────────────────────────────────────────────────

const LLMConfigSchema = z.object({
  provider: z.enum(['ollama', 'openai', 'qwen', 'claude', 'gemini']),
  model: z.string().min(1),
  baseUrl: z.string().optional(),
  apiKey: z.string().optional(),
});

const ServerConfigSchema = z.object({
  port: z.number().int().min(1).max(65535).default(3000),
});

export const LightClawConfigSchema = z.object({
  llm:      LLMConfigSchema,
  server:   ServerConfigSchema,
  language: z.enum(['en', 'id']).default('en'),
});

export type LightClawConfig = z.infer<typeof LightClawConfigSchema>;

// ─── Paths ────────────────────────────────────────────────────────────────────

export const CONFIG_DIR = join(homedir(), '.lightclaw');
export const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

// ─── Load / Save ──────────────────────────────────────────────────────────────

export function loadConfig(): LightClawConfig | null {
  if (!existsSync(CONFIG_FILE)) return null;

  try {
    const raw = readFileSync(CONFIG_FILE, 'utf-8');
    const parsed = LightClawConfigSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveConfig(config: LightClawConfig): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
}

export function configExists(): boolean {
  return existsSync(CONFIG_FILE);
}

/**
 * Apply config values to process.env so LLM providers pick them up.
 * Called once at CLI startup before any command runs.
 */
export function applyConfig(config: LightClawConfig): void {
  // Apply language
  setLang(config.language as Lang);

  process.env['LLM_PROVIDER'] = config.llm.provider;

  switch (config.llm.provider) {
    case 'ollama':
      if (config.llm.baseUrl) process.env['OLLAMA_BASE_URL'] = config.llm.baseUrl;
      process.env['OLLAMA_MODEL'] = config.llm.model;
      break;
    case 'openai':
      process.env['OPENAI_MODEL'] = config.llm.model;
      if (config.llm.apiKey) process.env['OPENAI_API_KEY'] = config.llm.apiKey;
      if (config.llm.baseUrl) process.env['OPENAI_BASE_URL'] = config.llm.baseUrl;
      break;
    case 'qwen':
      process.env['QWEN_MODEL'] = config.llm.model;
      if (config.llm.apiKey) process.env['QWEN_API_KEY'] = config.llm.apiKey;
      break;
    case 'claude':
      process.env['CLAUDE_MODEL'] = config.llm.model;
      if (config.llm.apiKey) process.env['ANTHROPIC_API_KEY'] = config.llm.apiKey;
      break;
    case 'gemini':
      process.env['GEMINI_MODEL'] = config.llm.model;
      if (config.llm.apiKey) process.env['GEMINI_API_KEY'] = config.llm.apiKey;
      break;
  }

  process.env['PORT'] = String(config.server.port);
}
