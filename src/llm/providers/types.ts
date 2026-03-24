import type { LLMMessage, LLMResponse } from '../../types/index.js';

export interface LLMProvider {
  readonly name: string;
  generate(messages: readonly LLMMessage[], signal?: AbortSignal): Promise<LLMResponse>;
}
