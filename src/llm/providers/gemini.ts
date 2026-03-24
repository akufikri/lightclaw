/**
 * Gemini (Google AI) provider.
 *
 * Uses the Google AI `generateContent` REST API — different from OpenAI:
 * - System messages become `systemInstruction`
 * - User/assistant roles map to 'user' / 'model'
 * - API key is passed as a query param
 *
 * Models: gemini-2.0-flash | gemini-1.5-flash | gemini-1.5-pro
 * Docs:   https://ai.google.dev/api/generate-content
 */
import type { LLMMessage, LLMResponse } from '../../types/index.js';
import type { LLMProvider } from './types.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-2.0-flash';

// ─── Response type guards ─────────────────────────────────────────────────────

interface GeminiResponse {
  candidates: Array<{
    content: {
      parts: Array<{ text: string }>;
    };
  }>;
}

function isGeminiResponse(data: unknown): data is GeminiResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'candidates' in data &&
    Array.isArray((data as GeminiResponse).candidates) &&
    typeof (data as GeminiResponse).candidates[0]?.content?.parts[0]?.text === 'string'
  );
}

// ─── Role mapping ─────────────────────────────────────────────────────────────

function toGeminiRole(role: LLMMessage['role']): 'user' | 'model' {
  return role === 'assistant' ? 'model' : 'user';
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export class GeminiProvider implements LLMProvider {
  readonly name = 'gemini';

  private readonly model: string;
  private readonly apiKey: string;

  constructor(model?: string, apiKey?: string) {
    const key = apiKey ?? process.env['GEMINI_API_KEY'];
    if (!key) throw new Error('GEMINI_API_KEY is not set');
    this.apiKey = key;
    this.model = model ?? process.env['GEMINI_MODEL'] ?? DEFAULT_MODEL;
  }

  async generate(messages: readonly LLMMessage[], signal?: AbortSignal): Promise<LLMResponse> {
    // Separate system prompt from conversation
    const systemMessages = messages.filter((m) => m.role === 'system');
    const conversationMessages = messages.filter((m) => m.role !== 'system');

    const systemText = systemMessages.map((m) => m.content).join('\n\n');

    const body: Record<string, unknown> = {
      contents: conversationMessages.map((m) => ({
        role: toGeminiRole(m.role),
        parts: [{ text: m.content }],
      })),
    };

    if (systemText) {
      body['systemInstruction'] = { parts: [{ text: systemText }] };
    }

    const url = `${API_BASE}/${this.model}:generateContent?key=${this.apiKey}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal !== undefined ? { signal } : {}),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => response.statusText);
      throw new Error(`Gemini error ${response.status}: ${errText}`);
    }

    const data: unknown = await response.json();
    if (!isGeminiResponse(data)) {
      throw new Error('Gemini returned unexpected response shape');
    }

    const text = data.candidates[0]?.content.parts.map((p) => p.text).join('') ?? '';
    if (!text) throw new Error('Gemini returned empty content');

    return { content: text, model: this.model };
  }
}
