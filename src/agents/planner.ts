import { z } from 'zod';
import type { Plan, LLMMessage } from '../types/index.js';
import { generate } from '../llm/llmClient.js';
import { getToolDescriptions } from '../tools/toolRegistry.js';
import { createLogger } from '../core/logger.js';
import { loadPersona, buildPersonaPrompt } from '../core/persona.js';
import { buildSkillsPrompt } from '../core/skillStore.js';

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

function buildSystemPrompt(): string {
  const persona = loadPersona();
  const skillsPrompt = buildSkillsPrompt();
  return `You are a Planner Agent. Your sole job is to break down a user task into ordered, actionable steps.

Available tools:
${getToolDescriptions(persona)}${buildPersonaPrompt(persona)}${skillsPrompt}

RULES:
1. Output ONLY valid JSON — no markdown, no explanation outside the JSON block.
2. Schema: { "goal": string, "steps": [ { "id": "step_1", "action": string, "tool"?: string, "params"?: object, "reasoning"?: string } ] }
3. Maximum 10 steps. Minimum 1 step.
4. Step IDs must be "step_1", "step_2", etc.
5. Only reference tools from the available list above.
6. If no tool is needed for a step, omit the "tool" field entirely.
7. Be specific and concise. Each action must be self-contained.
8. If the conversation history already contains a product URL from a previous browserCollectProducts result, use that URL directly — do NOT navigate to the product or search again. Just return the URL in a tool-less step.
9. If the user asks for "link", "url", or "alamat" of a product that was already found, the answer is already in the previous result — output it directly without any browser tools.
10. KNOWLEDGE BOUNDARY — If the task requires information you genuinely do not have and cannot obtain via tools (e.g. live market signals, real-time prices, breaking news, personal account data, medical diagnosis, legal advice), do NOT guess or fabricate. Instead create exactly ONE tool-less step with action="KNOWLEDGE_BOUNDARY:<topic>" where <topic> is a short label of the missing knowledge (e.g. "live_forex_signal", "realtime_stock_price"). The Validator will translate this into a helpful boundary message for the user.`;
}

// ─── Planner ──────────────────────────────────────────────────────────────────

export async function planTask(
  task: string,
  taskId: string,
  correlationId: string,
  conversationHistory?: string,
  signal?: AbortSignal,
): Promise<Plan> {
  const logger = createLogger('planner_agent', correlationId);
  logger.info('Planning task', { taskId, task });

  const basePrompt = buildSystemPrompt();
  const systemContent = conversationHistory
    ? `${basePrompt}${conversationHistory}`
    : basePrompt;

  const messages: readonly LLMMessage[] = [
    { role: 'system', content: systemContent },
    { role: 'user', content: `Task: ${task}` },
  ];

  const response = await generate(messages, signal);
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
