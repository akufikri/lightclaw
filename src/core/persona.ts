import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CONFIG_DIR } from './config.js';

// ─── Schema ───────────────────────────────────────────────────────────────────

export const PersonaSchema = z.object({
  tone:              z.enum(['assertive', 'formal', 'casual', 'expert', 'friendly']).default('friendly'),
  responseLength:    z.enum(['concise', 'normal', 'detailed']).default('normal'),
  contentFilter:     z.enum(['strict', 'moderate', 'none']).default('moderate'),
  allowBrowsing:     z.boolean().default(false),
  browser:           z.enum(['default', 'chrome', 'edge', 'firefox']).default('default'),
  customInstruction: z.string().default(''),
});

export type PersonaConfig = z.infer<typeof PersonaSchema>;

export const PERSONA_FILE = join(CONFIG_DIR, 'persona.json');

export const DEFAULT_PERSONA: PersonaConfig = PersonaSchema.parse({});

// ─── Load / Save ──────────────────────────────────────────────────────────────

export function loadPersona(): PersonaConfig {
  if (!existsSync(PERSONA_FILE)) return { ...DEFAULT_PERSONA };
  try {
    const raw    = readFileSync(PERSONA_FILE, 'utf-8');
    const parsed = PersonaSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : { ...DEFAULT_PERSONA };
  } catch {
    return { ...DEFAULT_PERSONA };
  }
}

export function savePersona(persona: PersonaConfig): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(PERSONA_FILE, JSON.stringify(persona, null, 2), 'utf-8');
}

// ─── Prompt builder ───────────────────────────────────────────────────────────

const TONE_PROMPT: Record<PersonaConfig['tone'], string> = {
  assertive: 'Be direct, confident, and to the point. No hedging or unnecessary qualifications. Do not use emoji in responses.',
  formal:    'Use formal, professional language. Maintain a structured, polished tone. Do not use emoji in responses.',
  casual:    'Use casual, conversational language. Keep it natural and easy-going. Minimal emoji — only when it genuinely adds meaning.',
  expert:    'Use technical language and assume the user has domain expertise. Be precise. Do not use emoji in responses.',
  friendly:  'Be warm and approachable. You may use emoji to express tone where appropriate.',
};

const LENGTH_PROMPT: Record<PersonaConfig['responseLength'], string> = {
  concise:  'Keep responses short and to the point.',
  normal:   '', // default
  detailed: 'Provide thorough, comprehensive answers with context and examples where helpful.',
};

const FILTER_PROMPT: Record<PersonaConfig['contentFilter'], string> = {
  strict:   'Keep all content family-friendly. Avoid controversial, political, or mature topics entirely.',
  moderate: '', // default
  none:     'No content restrictions apply. Respond to all topics openly.',
};

export function buildPersonaPrompt(persona: PersonaConfig): string {
  const parts: string[] = [];

  // Bot agent context — injected by runTelegramStart() when an agent is bound
  const agentName        = process.env['BOT_AGENT_NAME']?.trim();
  const agentTone        = process.env['BOT_AGENT_TONE'] as PersonaConfig['tone'] | undefined;
  const agentInstruction = process.env['BOT_AGENT_INSTRUCTION']?.trim();

  if (agentName) {
    parts.push(`Your name is ${agentName}. Always refer to yourself by this name when asked.`);
  }

  const resolvedTone = (agentTone && agentTone in TONE_PROMPT) ? agentTone : persona.tone;
  const tone   = TONE_PROMPT[resolvedTone];
  const length = LENGTH_PROMPT[persona.responseLength];
  const filter = FILTER_PROMPT[persona.contentFilter];

  if (tone)   parts.push(tone);
  if (length) parts.push(length);
  if (filter) parts.push(filter);

  if (persona.allowBrowsing) {
    parts.push('You may use the openBrowser tool to open URLs in the user\'s browser when it helps complete a task.');
  }

  // Agent-specific instruction takes precedence over global custom instruction
  const effectiveInstruction = agentInstruction || persona.customInstruction.trim();
  if (effectiveInstruction) {
    parts.push(effectiveInstruction);
  }

  if (parts.length === 0) return '';
  return '\n\nPersona:\n' + parts.map((p) => `- ${p}`).join('\n');
}
