import type { LLMMessage, LLMResponse } from '../types/index.js';
import type { LLMProvider } from './providers/types.js';
import { OllamaProvider } from './providers/ollama.js';
import { OpenAIProvider } from './providers/openai.js';
import { QwenProvider } from './providers/qwen.js';
import { ClaudeProvider } from './providers/claude.js';
import { GeminiProvider } from './providers/gemini.js';

export type { LLMProvider };

export const SUPPORTED_PROVIDERS = ['ollama', 'openai', 'qwen', 'claude', 'gemini'] as const;
export type ProviderName = (typeof SUPPORTED_PROVIDERS)[number];

function createProvider(): LLMProvider {
  const provider = process.env['LLM_PROVIDER'] ?? 'ollama';
  switch (provider) {
    case 'ollama':  return new OllamaProvider();
    case 'openai':  return new OpenAIProvider();
    case 'qwen':    return new QwenProvider();
    case 'claude':  return new ClaudeProvider();
    case 'gemini':  return new GeminiProvider();
    default:
      throw new Error(
        `Unknown LLM_PROVIDER="${provider}". Supported: ${SUPPORTED_PROVIDERS.join(' | ')}`,
      );
  }
}

/**
 * Generate a response from the configured LLM provider.
 * Provider is determined by the LLM_PROVIDER environment variable (set via config).
 */
export async function generate(messages: readonly LLMMessage[], signal?: AbortSignal): Promise<LLMResponse> {
  return createProvider().generate(messages, signal);
}
