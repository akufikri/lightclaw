import type { Plan, ExecutionResult, StepResult, ToolInput, ToolName, EventHandler } from '../types/index.js';
import { TOOL_NAMES } from '../types/index.js';
import { safeExec } from '../tools/safeExec.js';
import { createLogger } from '../core/logger.js';

// ─── Type guard ───────────────────────────────────────────────────────────────

const TOOL_NAME_SET = new Set<string>(TOOL_NAMES);

function isToolName(name: string): name is ToolName {
  return TOOL_NAME_SET.has(name);
}

// ─── Executor ─────────────────────────────────────────────────────────────────

export async function executePlan(
  plan: Plan,
  correlationId: string,
  onEvent?: EventHandler,
): Promise<ExecutionResult> {
  const logger = createLogger('executor_agent', correlationId);
  logger.info('Executing plan', { taskId: plan.taskId, stepCount: plan.steps.length });

  const stepResults: StepResult[] = [];
  const total = plan.steps.length;

  for (const [index, step] of plan.steps.entries()) {
    logger.info('Starting step', { stepId: step.id, action: step.action, tool: step.tool });

    onEvent?.({
      type: 'step_start',
      step: { id: step.id, action: step.action, index, total },
    });

    let result: StepResult;

    if (step.tool !== undefined) {
      const toolName = step.tool;

      if (!isToolName(toolName)) {
        result = {
          stepId: step.id,
          status: 'failed',
          output: null,
          error: `Tool "${toolName}" is not in the whitelist`,
        };
        logger.warn('Blocked: tool not whitelisted', { stepId: step.id, tool: toolName });
        stepResults.push(result);
        continue;
      }

      const toolInput: ToolInput = {
        name: toolName,
        params: step.params ?? {},
      };

      const toolOutput = await safeExec(toolInput);

      result = {
        stepId: step.id,
        status: toolOutput.success ? 'success' : 'failed',
        output: toolOutput.result ?? null,
        ...(toolOutput.error !== undefined ? { error: toolOutput.error } : {}),
      };
    } else {
      // Pure reasoning / no-tool step — mark complete
      result = {
        stepId: step.id,
        status: 'success',
        output: { message: `Completed: ${step.action}` },
      };
    }

    stepResults.push(result);
    logger.info('Step done', { stepId: step.id, status: result.status });

    onEvent?.({
      type: 'step_done',
      step: { id: step.id, action: step.action, index, total },
      status: result.status === 'success' ? 'success' : 'failed',
      ...(result.error !== undefined ? { error: result.error } : {}),
    });
  }

  const allSucceeded = stepResults.every((r) => r.status === 'success');
  logger.done('Execution complete', { taskId: plan.taskId, allSucceeded });

  return { taskId: plan.taskId, stepResults, allSucceeded };
}
