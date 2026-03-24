/**
 * Qwen (Alibaba Cloud DashScope) provider.
 *
 * Uses DashScope's OpenAI-compatible endpoint — same request/response shape
 * as OpenAI but with a different base URL and API key.
 *
 * Models: qwen-turbo | qwen-plus | qwen-max | qwen-long
 * Docs:   https://www.alibabacloud.com/help/en/model-studio/developer-reference/compatibility-of-openai-with-dashscope
 */
import { OpenAIProvider } from './openai.js';
import type { LLMMessage, LLMResponse } from '../../types/index.js';
import type { LLMProvider } from './types.js';

const QWEN_BASE = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const DEFAULT_MODEL = 'qwen-turbo';

export class QwenProvider implements LLMProvider {
  readonly name = 'qwen';

  private readonly inner: OpenAIProvider;

  constructor() {
    const key = process.env['QWEN_API_KEY'];
    if (!key) throw new Error('QWEN_API_KEY is not set');

    this.inner = new OpenAIProvider(
      QWEN_BASE,
      process.env['QWEN_MODEL'] ?? DEFAULT_MODEL,
      key,
    );
  }

  async generate(messages: readonly LLMMessage[], signal?: AbortSignal): Promise<LLMResponse> {
    return this.inner.generate(messages, signal);
  }
}
