import { describe, it, expect } from 'vitest';
import { safeExec } from './safeExec.js';

describe('safeExec — calculate', () => {
  it('evaluates valid arithmetic expressions', async () => {
    const result = await safeExec({ name: 'calculate', params: { expression: '2 + 3' } });
    expect(result.success).toBe(true);
    expect(result.result).toBe(5);
  });

  it('handles complex expressions with parentheses', async () => {
    const result = await safeExec({ name: 'calculate', params: { expression: '(10 + 5) * 2' } });
    expect(result.success).toBe(true);
    expect(result.result).toBe(30);
  });

  it('handles decimal numbers', async () => {
    const result = await safeExec({ name: 'calculate', params: { expression: '1.5 + 2.5' } });
    expect(result.success).toBe(true);
    expect(result.result).toBe(4);
  });

  it('rejects expressions with letters (injection attempt)', async () => {
    const result = await safeExec({
      name: 'calculate',
      params: { expression: 'process.env.SECRET' },
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Only digits/i);
  });

  it('rejects empty expression', async () => {
    const result = await safeExec({ name: 'calculate', params: { expression: '' } });
    expect(result.success).toBe(false);
  });

  it('rejects missing expression param', async () => {
    const result = await safeExec({ name: 'calculate', params: {} });
    expect(result.success).toBe(false);
  });
});

describe('safeExec — fetch', () => {
  it('rejects non-whitelisted URLs', async () => {
    const result = await safeExec({
      name: 'fetch',
      params: { url: 'https://evil.com/steal' },
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/whitelist/i);
  });

  it('rejects localhost URLs', async () => {
    const result = await safeExec({
      name: 'fetch',
      params: { url: 'https://localhost/admin' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid URL format', async () => {
    const result = await safeExec({
      name: 'fetch',
      params: { url: 'not-a-url' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects missing url param', async () => {
    const result = await safeExec({ name: 'fetch', params: {} });
    expect(result.success).toBe(false);
  });
});

describe('safeExec — readFile', () => {
  it('rejects paths outside allowed directories', async () => {
    const result = await safeExec({
      name: 'readFile',
      params: { path: '/etc/passwd' },
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/not allowed/i);
  });

  it('rejects path traversal attempts', async () => {
    const result = await safeExec({
      name: 'readFile',
      params: { path: './data/../../../etc/passwd' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects src directory access', async () => {
    const result = await safeExec({
      name: 'readFile',
      params: { path: './src/core/orchestrator.ts' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects missing path param', async () => {
    const result = await safeExec({ name: 'readFile', params: {} });
    expect(result.success).toBe(false);
  });
});
