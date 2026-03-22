import { Hono } from 'hono';
import { z } from 'zod';
import { runTask } from '../core/orchestrator.js';
import { createLogger } from '../core/logger.js';

const app = new Hono();

// ─── Request schema ───────────────────────────────────────────────────────────

const RunTaskSchema = z.object({
  task: z.string().min(1, 'task must not be empty').max(1000, 'task must not exceed 1000 characters'),
  sessionId: z.string().optional(),
});

// ─── Middleware: request logging ──────────────────────────────────────────────

app.use('*', async (c, next) => {
  const logger = createLogger('http_middleware');
  logger.info('Incoming request', { method: c.req.method, path: c.req.path });
  await next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────

app.post('/run', async (c) => {
  const logger = createLogger('api_post_run');
  logger.info('POST /run handler', { method: 'POST', path: '/run' });

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    logger.warn('Failed to parse request body as JSON');
    return c.json(
      {
        status: 'error',
        code: 'INVALID_JSON',
        message: 'Request body must be valid JSON',
        correlationId: logger.correlationId,
      },
      400,
    );
  }

  const parsed = RunTaskSchema.safeParse(body);
  if (!parsed.success) {
    logger.warn('Request validation failed', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return c.json(
      {
        status: 'error',
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), issue: i.message })),
        correlationId: logger.correlationId,
      },
      400,
    );
  }

  const result = await runTask({
    task: parsed.data.task,
    ...(parsed.data.sessionId !== undefined ? { sessionId: parsed.data.sessionId } : {}),
  });

  logger.done('POST /run complete', { taskId: result.taskId, status: result.status });

  const httpStatus = result.status === 'success' ? 200 : 500;
  return c.json(result, httpStatus);
});

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'lightclaw',
    timestamp: new Date().toISOString(),
  });
});

app.notFound((c) => {
  return c.json({ status: 'error', code: 'NOT_FOUND', message: `Route not found: ${c.req.path}` }, 404);
});

export { app };
