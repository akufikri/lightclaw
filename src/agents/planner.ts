import { z } from 'zod';
import type { Plan, LLMMessage } from '../types/index.js';
import { generate } from '../llm/llmClient.js';
import { getToolDescriptions } from '../tools/toolRegistry.js';
import { createLogger } from '../core/logger.js';

// ─── Response schema ──────────────────────────────────────────────────────────

const StepSchema = z.object({
  id: z.string().min(1),
  action: z.string().min(1),
  tool: z.string().optional(),
  params: z.record(z.unknown()).optional(),
  reasoning: z.string().optional(),
});

const PlanResponseSchema = z.object({
  goal: z.string().min(1),
  steps: z.array(StepSchema).min(1).max(10),
});

// ─── System prompt ────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a Planner Agent. Your sole job is to break down a user task into ordered, actionable steps.

Available tools:
${getToolDescriptions()}

RULES:
1. Output ONLY valid JSON — no markdown, no explanation outside the JSON block.
2. Schema: { "goal": string, "steps": [ { "id": "step_1", "action": string, "tool"?: string, "params"?: object, "reasoning"?: string } ] }
3. Maximum 10 steps. Minimum 1 step.
4. Step IDs must be "step_1", "step_2", etc.
5. Only reference tools from the available list above.
6. If no tool is needed for a step, omit the "tool" field entirely.
7. Be specific and concise. Each action must be self-contained.`;

// ─── Planner ──────────────────────────────────────────────────────────────────

export async function planTask(
  task: string,
  taskId: string,
  correlationId: string,
  conversationHistory?: string,
): Promise<Plan> {
  const logger = createLogger('planner_agent', correlationId);
  logger.info('Planning task', { taskId, task });

  const systemContent = conversationHistory
    ? `${SYSTEM_PROMPT}${conversationHistory}`
    : SYSTEM_PROMPT;

  const messages: readonly LLMMessage[] = [
    { role: 'system', content: systemContent },
    { role: 'user', content: `Task: ${task}` },
  ];

  const response = await generate(messages);
  logger.debug('LLM responded', { model: response.model, length: response.content.length });

  // Extract JSON block — LLM may wrap output in markdown code fences
  const jsonMatch = response.content.match(/\{[\s\S]*\}/);
  if (!jsonMatch?.[0]) {
    throw new Error('Planner: LLM did not return a JSON object');
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(jsonMatch[0]);
  } catch {
    throw new Error('Planner: LLM returned malformed JSON');
  }

  const parsed = PlanResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new Error(`Planner: Invalid plan structure — ${parsed.error.message}`);
  }

  const plan: Plan = {
    taskId,
    goal: parsed.data.goal,
    steps: parsed.data.steps.map((s) => ({
      id: s.id,
      action: s.action,
      ...(s.tool !== undefined ? { tool: s.tool } : {}),
      ...(s.params !== undefined ? { params: s.params as Record<string, unknown> } : {}),
      ...(s.reasoning !== undefined ? { reasoning: s.reasoning } : {}),
    })),
  };

  logger.done('Plan ready', { taskId, stepCount: plan.steps.length, goal: plan.goal });
  return plan;
}
