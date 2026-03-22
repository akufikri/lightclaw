import type { ToolName } from '../types/index.js';

export interface ToolDefinition {
  readonly name: ToolName;
  readonly description: string;
  readonly params: Record<string, string>;
}

export const TOOL_REGISTRY: readonly ToolDefinition[] = Object.freeze([
  {
    name: 'fetch',
    description: 'Make an HTTP GET/POST request to a whitelisted HTTPS URL',
    params: {
      url: 'string — must start with a whitelisted prefix (e.g. https://api.github.com)',
      method: '"GET" | "POST" — optional, defaults to GET',
      body: 'string — optional request body for POST',
    },
  },
  {
    name: 'readFile',
    description: 'Read a file from allowed read-only paths (./data/ or ./docs/)',
    params: {
      path: 'string — must start with ./data/ or ./docs/',
    },
  },
  {
    name: 'calculate',
    description: 'Evaluate a simple arithmetic expression (+, -, *, /, parentheses)',
    params: {
      expression: 'string — e.g. "2 + 3 * (4 - 1)"',
    },
  },
]);

export function getToolDescriptions(): string {
  return TOOL_REGISTRY.map(
    (t) => `- ${t.name}: ${t.description}\n  params: ${JSON.stringify(t.params, null, 2)}`,
  ).join('\n\n');
}
