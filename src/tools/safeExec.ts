import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { ToolInput, ToolOutput } from '../types/index.js';
import { isUrlAllowed, isPathAllowed } from './whitelist.js';

// ─── Parameter schemas ────────────────────────────────────────────────────────

const FetchParamsSchema = z.object({
  url: z.string().url(),
  method: z.enum(['GET', 'POST']).default('GET'),
  body: z.string().optional(),
});

const ReadFileParamsSchema = z.object({
  path: z.string().min(1),
});

// Strictly allow only arithmetic characters — no letters, so no property access possible
const CalculateParamsSchema = z.object({
  expression: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[\d\s+\-*/().]+$/, 'Only digits, spaces, and arithmetic operators (+−*/()) allowed'),
});

// ─── Tool implementations ─────────────────────────────────────────────────────

async function executeFetch(params: Record<string, unknown>): Promise<ToolOutput> {
  const parsed = FetchParamsSchema.safeParse(params);
  if (!parsed.success) {
    return { success: false, error: `Invalid fetch params: ${parsed.error.message}` };
  }

  const { url, method, body } = parsed.data;

  if (!isUrlAllowed(url)) {
    return { success: false, error: `URL is not in the whitelist: ${url}` };
  }

  let response: Response;
  try {
    const init: RequestInit = {
      method,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'LightClaw/0.1' },
      redirect: 'manual', // Prevent open-redirect / SSRF via redirects
      ...(body !== undefined ? { body } : {}),
    };
    response = await fetch(url, init);
  } catch (e) {
    return { success: false, error: `Network error: ${e instanceof Error ? e.message : 'unknown'}` };
  }

  const text = await response.text();
  return {
    success: true,
    result: {
      status: response.status,
      // Truncate to avoid overwhelming context
      body: text.slice(0, 2000),
    },
  };
}

function executeReadFile(params: Record<string, unknown>): ToolOutput {
  const parsed = ReadFileParamsSchema.safeParse(params);
  if (!parsed.success) {
    return { success: false, error: `Invalid readFile params: ${parsed.error.message}` };
  }

  const { path } = parsed.data;

  if (!isPathAllowed(path)) {
    return { success: false, error: `Path not allowed: ${path}` };
  }

  try {
    const content = readFileSync(path, 'utf-8');
    return { success: true, result: content.slice(0, 5000) };
  } catch (e) {
    return { success: false, error: `Read error: ${e instanceof Error ? e.message : 'unknown'}` };
  }
}

function executeCalculate(params: Record<string, unknown>): ToolOutput {
  const parsed = CalculateParamsSchema.safeParse(params);
  if (!parsed.success) {
    return { success: false, error: `Invalid expression: ${parsed.error.message}` };
  }

  try {
    // Safe: regex above ensures expression contains only digits, spaces, and
    // arithmetic operators (+−*/().) — no letters means no property/function access.
    // eslint-disable-next-line no-new-func
    const result = new Function(`"use strict"; return (${parsed.data.expression})`)() as unknown;
    if (typeof result !== 'number' || !isFinite(result)) {
      return { success: false, error: 'Expression did not evaluate to a finite number' };
    }
    return { success: true, result };
  } catch {
    return { success: false, error: 'Calculation failed — check expression syntax' };
  }
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

export async function safeExec(tool: ToolInput): Promise<ToolOutput> {
  switch (tool.name) {
    case 'fetch':
      return executeFetch(tool.params);
    case 'readFile':
      return executeReadFile(tool.params);
    case 'calculate':
      return executeCalculate(tool.params);
  }
}
