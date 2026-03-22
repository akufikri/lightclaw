import { describe, it, expect } from 'vitest';
import { isUrlAllowed, isPathAllowed } from './whitelist.js';

describe('isUrlAllowed', () => {
  it('allows whitelisted HTTPS URLs', () => {
    expect(isUrlAllowed('https://api.github.com/repos/foo/bar')).toBe(true);
    expect(isUrlAllowed('https://jsonplaceholder.typicode.com/todos/1')).toBe(true);
    expect(isUrlAllowed('https://httpbin.org/get')).toBe(true);
  });

  it('blocks non-whitelisted URLs', () => {
    expect(isUrlAllowed('https://evil.com/steal')).toBe(false);
    expect(isUrlAllowed('https://google.com')).toBe(false);
  });

  it('blocks HTTP (non-HTTPS) URLs', () => {
    expect(isUrlAllowed('http://api.github.com')).toBe(false);
    expect(isUrlAllowed('http://jsonplaceholder.typicode.com/todos/1')).toBe(false);
  });

  it('blocks localhost and internal IPs (SSRF prevention)', () => {
    expect(isUrlAllowed('https://localhost/admin')).toBe(false);
    expect(isUrlAllowed('https://127.0.0.1')).toBe(false);
    expect(isUrlAllowed('https://192.168.1.1')).toBe(false);
    expect(isUrlAllowed('https://10.0.0.1')).toBe(false);
    expect(isUrlAllowed('https://172.16.0.1')).toBe(false);
    expect(isUrlAllowed('https://169.254.169.254/latest/meta-data')).toBe(false);
  });

  it('blocks malformed URLs', () => {
    expect(isUrlAllowed('not-a-url')).toBe(false);
    expect(isUrlAllowed('')).toBe(false);
    expect(isUrlAllowed('javascript:alert(1)')).toBe(false);
  });
});

describe('isPathAllowed', () => {
  it('allows paths under ./data/ and ./docs/', () => {
    expect(isPathAllowed('./data/memory.json')).toBe(true);
    expect(isPathAllowed('./docs/mvp.md')).toBe(true);
    expect(isPathAllowed('./data/logs.json')).toBe(true);
  });

  it('blocks paths outside allowed prefixes', () => {
    expect(isPathAllowed('/etc/passwd')).toBe(false);
    expect(isPathAllowed('./src/index.ts')).toBe(false);
    expect(isPathAllowed('~/.ssh/id_rsa')).toBe(false);
  });

  it('blocks path traversal attempts', () => {
    expect(isPathAllowed('./data/../../../etc/passwd')).toBe(false);
    expect(isPathAllowed('./docs/../../secret')).toBe(false);
    expect(isPathAllowed('./data/\0evil')).toBe(false);
  });
});
