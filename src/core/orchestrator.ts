import { randomUUID } from 'node:crypto';
import type { TaskRequest, TaskResponse, EventHandler } from '../types/index.js';
import { planTask } from '../agents/planner.js';
import { executePlan } from '../agents/executor.js';
import { validateResult } from '../agents/validator.js';
import { appendLongTerm, setShortTerm } from './memory.js';
import { createLogger } from './logger.js';
import { formatHistoryForPrompt, appendToSession } from './session.js';

/**
 * Core pipeline: User → Planner → Executor → Validator → Result
 *
 * @param request  The task request (task string + optional sessionId)
 * @param onEvent  Optional callback for real-time phase/step events (used by CLI)
 */
export async function runTask(
  request: TaskRequest,
  onEvent?: EventHandler,
  signal?: AbortSignal,
): Promise<TaskResponse> {
  const correlationId = randomUUID();
  const taskId = randomUUID();
  const logger = createLogger('orchestrator', correlationId);

  logger.info('Task received', { taskId, task: request.task });

  try {
    // ── Phase 1: Plan ──────────────────────────────────────────────────────────
    onEvent?.({ type: 'phase_start', phase: 'planning' });
    logger.info('Phase 1: Planning', { taskId });

    const history = request.sessionId ? formatHistoryForPrompt(request.sessionId) : undefined;
    const plan = await planTask(request.task, taskId, correlationId, history, signal);
    setShortTerm(`plan:${taskId}`, plan);

    onEvent?.({ type: 'phase_done', phase: 'planning', meta: { stepCount: plan.steps.length } });

    // ── Phase 2: Execute ───────────────────────────────────────────────────────
    onEvent?.({ type: 'phase_start', phase: 'executing' });
    logger.info('Phase 2: Executing', { taskId });

    const executionResult = await executePlan(plan, correlationId, onEvent, signal);
    setShortTerm(`execution:${taskId}`, executionResult);

    onEvent?.({ type: 'phase_done', phase: 'executing' });

    // ── Shortcut: pure conversational plan → skip validator ────────────────────
    // If every step has output.response (no tool calls), the executor already
    // generated the final answer with persona context. Running the validator on
    // top of this confuses small models into marking valid=false. Skip it.
    const isAllConversational = executionResult.stepResults.every(
      (r) => r.status === 'success' &&
             r.output !== null &&
             typeof (r.output as Record<string, unknown>)['response'] === 'string',
    );

    if (isAllConversational) {
      // Collect the responses from all steps (usually just one)
      const answer = executionResult.stepResults
        .map((r) => ((r.output as Record<string, unknown>)['response'] as string).trim())
        .filter(Boolean)
        .join('\n\n');

      if (request.sessionId) {
        appendToSession(request.sessionId, 'user', request.task);
        appendToSession(request.sessionId, 'assistant', answer);
      }

      logger.done('Task complete (conversational shortcut)', { taskId, status: 'success' });
      onEvent?.({ type: 'phase_done', phase: 'validating', status: 'success' });

      return { taskId, status: 'success', reason: answer, correlationId };
    }

    // ── Phase 3: Validate (tool-based or mixed plans) ─────────────────────────
    onEvent?.({ type: 'phase_start', phase: 'validating' });
    logger.info('Phase 3: Validating', { taskId });

    const validationResult = await validateResult(plan, executionResult, correlationId, request.task, signal);

    onEvent?.({
      type: 'phase_done',
      phase: 'validating',
      status: validationResult.valid ? 'success' : 'failed',
    });

    // ── Persist ────────────────────────────────────────────────────────────────
    appendLongTerm({
      id: taskId,
      timestamp: new Date().toISOString(),
      task: request.task,
      plan,
      executionResult,
      validationResult,
    });

    if (request.sessionId) {
      appendToSession(request.sessionId, 'user', request.task);
      appendToSession(request.sessionId, 'assistant', validationResult.reason);
    }

    const status = validationResult.valid ? 'success' : 'failed';
    logger.done('Task complete', { taskId, status });

    return {
      taskId,
      status,
      result: { plan, executionResult, validationResult },
      reason: validationResult.reason,
      correlationId,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    logger.error('Task failed with exception', { taskId, error: message });

    onEvent?.({ type: 'phase_done', phase: 'validating', status: 'failed', error: message });

    return {
      taskId,
      status: 'failed',
      reason: 'An internal error occurred. Check server logs for details.',
      correlationId,
    };
  }
}
