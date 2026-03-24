import type { LLMMessage, LLMResponse } from '../../types/index.js';
import type { LLMProvider } from './types.js';

const DEFAULT_BASE = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';

interface OpenAIResponse {
  choices: Array<{ message: { content: string } }>;
}

function isOpenAIResponse(data: unknown): data is OpenAIResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'choices' in data &&
    Array.isArray((data as OpenAIResponse).choices) &&
    typeof (data as OpenAIResponse).choices[0]?.message?.content === 'string'
  );
}

export class OpenAIProvider implements LLMProvider {
  readonly name = 'openai';

  private readonly baseUrl: string;
  private readonly model: string;
  private readonly apiKey: string;

  constructor(baseUrl?: string, model?: string, apiKey?: string) {
    this.baseUrl = baseUrl ?? process.env['OPENAI_BASE_URL'] ?? DEFAULT_BASE;
    this.model = model ?? process.env['OPENAI_MODEL'] ?? DEFAULT_MODEL;

    const key = apiKey ?? process.env['OPENAI_API_KEY'];
    if (!key) throw new Error('OPENAI_API_KEY is not set');
    this.apiKey = key;
  }

  async generate(messages: readonly LLMMessage[], signal?: AbortSignal): Promise<LLMResponse> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ model: this.model, messages }),
      ...(signal !== undefined ? { signal } : {}),
    });

    if (!response.ok) {
      throw new Error(`OpenAI error ${response.status}: ${response.statusText}`);
    }

    const data: unknown = await response.json();
    if (!isOpenAIResponse(data)) {
      throw new Error('OpenAI returned unexpected response shape');
    }

    const content = data.choices[0]?.message.content;
    if (!content) throw new Error('OpenAI returned empty content');

    return { content, model: this.model };
  }
}
