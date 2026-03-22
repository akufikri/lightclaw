import { z } from 'zod';
import type { Plan, ExecutionResult, ValidationResult, LLMMessage } from '../types/index.js';
import { generate } from '../llm/llmClient.js';
import { createLogger } from '../core/logger.js';

// ─── Response schema ──────────────────────────────────────────────────────────

const ValidationResponseSchema = z.object({
  valid: z.boolean(),
  reason: z.string().min(1),
});

// ─── System prompt ────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a Validator Agent. Your job is to determine whether an execution result satisfies the original goal.

RULES:
1. Output ONLY valid JSON — no markdown, no extra text.
2. Schema: { "valid": boolean, "reason": string }
3. "valid" is true ONLY if all critical steps succeeded AND the goal appears to be achieved.
4. "reason" must clearly explain your decision in one or two sentences.
5. Be strict but fair — partial success should be "valid": false with an explanation.`;

// ─── Validator ────────────────────────────────────────────────────────────────

export async function validateResult(
  plan: Plan,
  executionResult: ExecutionResult,
  correlationId: string,
): Promise<ValidationResult> {
  const logger = createLogger('validator_agent', correlationId);
  logger.info('Validating result', { taskId: plan.taskId, allSucceeded: executionResult.allSucceeded });

  // Hybrid check: rule-based fast-path before calling LLM
  const failedSteps = executionResult.stepResults.filter((r) => r.status === 'failed');
  if (failedSteps.length > 0) {
    logger.warn('Execution had failures', {
      failedStepIds: failedSteps.map((s) => s.stepId),
    });
  }

  const summary = {
    goal: plan.goal,
    steps: plan.steps.map((s) => ({ id: s.id, action: s.action })),
    results: executionResult.stepResults.map((r) => ({
      stepId: r.stepId,
      status: r.status,
      output: r.output,
      ...(r.error !== undefined ? { error: r.error } : {}),
    })),
  };

  const messages: readonly LLMMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Evaluate this execution result:\n\n${JSON.stringify(summary, null, 2)}`,
    },
  ];

  const response = await generate(messages);
  logger.debug('Validator LLM responded', { model: response.model });

  const jsonMatch = response.content.match(/\{[\s\S]*\}/);
  if (!jsonMatch?.[0]) {
    logger.error('Validator: LLM did not return JSON');
    return { valid: false, reason: 'Validator could not parse LLM response', taskId: plan.taskId };
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(jsonMatch[0]);
  } catch {
    return { valid: false, reason: 'Validator: LLM returned malformed JSON', taskId: plan.taskId };
  }

  const parsed = ValidationResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    return {
      valid: false,
      reason: `Validator schema mismatch: ${parsed.error.message}`,
      taskId: plan.taskId,
    };
  }

  logger.done('Validation complete', { taskId: plan.taskId, valid: parsed.data.valid });
  return { valid: parsed.data.valid, reason: parsed.data.reason, taskId: plan.taskId };
}
