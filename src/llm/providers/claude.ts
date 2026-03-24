/**
 * Claude (Anthropic) provider.
 *
 * Uses the Anthropic Messages API — different from OpenAI:
 * - System messages are extracted and sent as a top-level `system` field
 * - Response is in `content[].text` not `choices[].message.content`
 * - Requires `anthropic-version` header
 *
 * Models: claude-opus-4-6 | claude-sonnet-4-6 | claude-haiku-4-5-20251001
 * Docs:   https://docs.anthropic.com/en/api/messages
 */
import type { LLMMessage, LLMResponse } from '../../types/index.js';
import type { LLMProvider } from './types.js';

const API_BASE = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_MODEL = 'claude-sonnet-4-6';
const DEFAULT_MAX_TOKENS = 4096;

// ─── Response type guards ─────────────────────────────────────────────────────

interface AnthropicResponse {
  content: Array<{ type: string; text: string }>;
}

function isAnthropicResponse(data: unknown): data is AnthropicResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'content' in data &&
    Array.isArray((data as AnthropicResponse).content) &&
    typeof (data as AnthropicResponse).content[0]?.text === 'string'
  );
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export class ClaudeProvider implements LLMProvider {
  readonly name = 'claude';

  private readonly model: string;
  private readonly apiKey: string;
  private readonly maxTokens: number;

  constructor(model?: string, apiKey?: string) {
    const key = apiKey ?? process.env['ANTHROPIC_API_KEY'];
    if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
    this.apiKey = key;
    this.model = model ?? process.env['CLAUDE_MODEL'] ?? DEFAULT_MODEL;
    this.maxTokens = parseInt(process.env['CLAUDE_MAX_TOKENS'] ?? String(DEFAULT_MAX_TOKENS), 10);
  }

  async generate(messages: readonly LLMMessage[], signal?: AbortSignal): Promise<LLMResponse> {
    // Anthropic separates system prompt from conversation messages
    const systemMessages = messages.filter((m) => m.role === 'system');
    const conversationMessages = messages.filter((m) => m.role !== 'system');

    const systemPrompt = systemMessages.map((m) => m.content).join('\n\n');

    const body: Record<string, unknown> = {
      model: this.model,
      max_tokens: this.maxTokens,
      messages: conversationMessages.map((m) => ({
        role: m.role, // 'user' | 'assistant'
        content: m.content,
      })),
    };

    if (systemPrompt) body['system'] = systemPrompt;

    const response = await fetch(`${API_BASE}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      ...(signal !== undefined ? { signal } : {}),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => response.statusText);
      throw new Error(`Anthropic error ${response.status}: ${errText}`);
    }

    const data: unknown = await response.json();
    if (!isAnthropicResponse(data)) {
      throw new Error('Anthropic returned unexpected response shape');
    }

    const text = data.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
    if (!text) throw new Error('Anthropic returned empty content');

    return { content: text, model: this.model };
  }
}
