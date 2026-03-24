import { z } from 'zod';
import type { Plan, ExecutionResult, ValidationResult, LLMMessage } from '../types/index.js';
import { generate } from '../llm/llmClient.js';
import { createLogger } from '../core/logger.js';
import { loadPersona, buildPersonaPrompt } from '../core/persona.js';

// ─── Response schema ──────────────────────────────────────────────────────────

const ValidationResponseSchema = z.object({
  valid: z.boolean(),
  reason: z.string().min(1),
});

// ─── System prompt ────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a Validator Agent. Your job is to check whether an execution result satisfies the original goal, then produce the final user-facing output.

RULES:
1. Output ONLY valid JSON — no markdown, no extra text.
2. Schema: { "valid": boolean, "reason": string }
3. "valid" is true if all steps succeeded and the goal is achieved.
4. When "valid" is TRUE: write "reason" as the final helpful answer to show the user.
   - For conversational steps: the output will be { "response": "..." } — use that text directly as the answer. Set valid=true.
   - For tool steps: summarise the result in a clear, human-readable way.
   - Never write meta-comments like "the execution was successful" — write the actual answer.
5. When "valid" is FALSE: write "reason" as a short explanation of what went wrong.
6. Be strict but fair — mark false only when the goal is genuinely not met.
7. LANGUAGE: Always write "reason" in the SAME language as the user's original task. If the task is in Indonesian, respond in Indonesian. If in English, respond in English.
8. FORMATTING — Structure multi-sentence answers as clean paragraphs. Use a blank line (\\n\\n) to separate distinct ideas. For lists, use plain dashes (- item) on separate lines — no bullet symbols or markdown. Keep "reason" as readable plain text; do NOT wrap in code blocks or use markdown headers.
9. EMOJI — By default, do NOT use emoji in "reason". Only include emoji if the Persona section above explicitly permits it (e.g. friendly tone). Never start "reason" with an emoji.
10. KNOWLEDGE BOUNDARY — If any step has action starting with "KNOWLEDGE_BOUNDARY:", set valid=false and write "reason" as a helpful boundary message structured as follows:

   <one sentence acknowledging the limitation without an emoji>.

   <one sentence explaining why: no live data access / specialized knowledge not loaded>.

   Beberapa cara untuk mengaktifkan kemampuan ini:
   - Tambahkan file pengetahuan via "lclaw skills" (upload .md atau .pdf berisi data relevan)
   - Berikan data secara langsung dalam pesan — paste informasi yang ingin dianalisis
   - Minta fetch dari sumber: "fetch [url] lalu analisis..."

   Do NOT guess or invent an answer for boundary topics.`;

// ─── Validator ────────────────────────────────────────────────────────────────

export async function validateResult(
  plan: Plan,
  executionResult: ExecutionResult,
  correlationId: string,
  originalTask?: string,
  signal?: AbortSignal,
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

  const taskNote = originalTask
    ? `\n\nUser's original task (use this to detect the response language): "${originalTask}"`
    : '';

  const personaContext = buildPersonaPrompt(loadPersona());
  const systemContent = personaContext
    ? `${personaContext}\n\n${SYSTEM_PROMPT}`
    : SYSTEM_PROMPT;

  const messages: readonly LLMMessage[] = [
    { role: 'system', content: systemContent },
    {
      role: 'user',
      content: `Evaluate this execution result:${taskNote}\n\n${JSON.stringify(summary, null, 2)}`,
    },
  ];

  const response = await generate(messages, signal);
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
