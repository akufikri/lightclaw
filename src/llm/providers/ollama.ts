import type { LLMMessage, LLMResponse } from '../../types/index.js';
import type { LLMProvider } from './types.js';

const DEFAULT_BASE = 'http://localhost:11434';
const DEFAULT_MODEL = 'llama3';

interface OllamaChatResponse {
  message: { content: string };
}

function isOllamaResponse(data: unknown): data is OllamaChatResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'message' in data &&
    typeof (data as OllamaChatResponse).message?.content === 'string'
  );
}

export class OllamaProvider implements LLMProvider {
  readonly name = 'ollama';

  private readonly baseUrl: string;
  private readonly model: string;

  constructor() {
    this.baseUrl = process.env['OLLAMA_BASE_URL'] ?? DEFAULT_BASE;
    this.model = process.env['OLLAMA_MODEL'] ?? DEFAULT_MODEL;
  }

  async generate(messages: readonly LLMMessage[], signal?: AbortSignal): Promise<LLMResponse> {
    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages, stream: false }),
      ...(signal !== undefined ? { signal } : {}),
    });

    if (!response.ok) {
      throw new Error(`Ollama error ${response.status}: ${response.statusText}`);
    }

    const data: unknown = await response.json();
    if (!isOllamaResponse(data)) {
      throw new Error('Ollama returned unexpected response shape');
    }

    return { content: data.message.content, model: this.model };
  }
}
