import type { ToolName } from '../types/index.js';
import type { PersonaConfig } from '../core/persona.js';

export interface ToolDefinition {
  readonly name: ToolName;
  readonly description: string;
  readonly params: Record<string, string>;
}

const CORE_TOOLS: readonly ToolDefinition[] = Object.freeze([
  {
    name: 'fetch',
    description: 'Make an HTTP GET/POST request to a whitelisted HTTPS URL',
    params: {
      url:    'string — must start with a whitelisted prefix (e.g. https://api.github.com)',
      method: '"GET" | "POST" — optional, defaults to GET',
      body:   'string — optional request body for POST',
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

const BROWSER_TOOLS: readonly ToolDefinition[] = [
  {
    name: 'browserNavigate',
    description: 'Navigate the browser to a URL and return the page title + visible text content',
    params: { url: 'string — any valid URL to navigate to' },
  },
  {
    name: 'browserGetContent',
    description: 'Get the current page title, URL, and visible text content',
    params: {},
  },
  {
    name: 'browserGetCurrentUrl',
    description: 'Get the current browser URL and page title. Use this when the user asks for the link/URL of the currently open page.',
    params: {},
  },
  {
    name: 'browserClick',
    description: 'Click an element on the current page. Tries CSS selector first, then role, then visible text. For search buttons on SPAs prefer browserPressKey with key="Enter" instead.',
    params: {
      selector: 'string (optional) — CSS selector, e.g. "button[type=submit]"',
      text:     'string (optional) — visible text of the element to click',
      role:     'string (optional) — ARIA role, e.g. "button", "link"',
    },
  },
  {
    name: 'browserPressKey',
    description: 'Press a keyboard key (e.g. Enter to submit a search). More reliable than clicking buttons on SPAs.',
    params: {
      key:      'string — key name, e.g. "Enter", "Tab", "Escape", "ArrowDown"',
      selector: 'string (optional) — CSS selector to focus before pressing key',
    },
  },
  {
    name: 'browserWaitFor',
    description: 'Wait until an element becomes visible. Use placeholder instead of CSS selector when possible — it is more reliable on SPAs.',
    params: {
      placeholder: 'string (optional) — placeholder text of element to wait for, e.g. "Cari di Tokopedia"',
      selector:    'string (optional) — CSS selector to wait for as fallback',
      timeout:     'number (optional) — max wait in ms, default 12000',
    },
  },
  {
    name: 'browserType',
    description: 'Type text into an input field. Use placeholder for search boxes (e.g. Tokopedia search box has placeholder "Cari di Tokopedia"). Falls back to CSS selector if placeholder is not found.',
    params: {
      text:        'string — text to type',
      placeholder: 'string (optional) — placeholder text of the input, e.g. "Cari di Tokopedia"',
      label:       'string (optional) — label text associated with the input',
      selector:    'string (optional) — CSS selector fallback',
    },
  },
  {
    name: 'browserScroll',
    description: 'Scroll the page and return newly visible content',
    params: {
      direction: '"down" | "up" — scroll direction (default: "down")',
      amount: 'number — pixels to scroll (default: 500)',
    },
  },
  {
    name: 'browserCollectProducts',
    description: 'PREFERRED for e-commerce search tasks. Scrolls the current page for up to maxSeconds (max 60s), extracts all product names, prices, AND direct product URLs visible, deduplicates, and returns a list sorted cheapest to most expensive. Works on any e-commerce site (Tokopedia, Shopee, Lazada, etc). Call this AFTER navigating to a search results page. The result already includes the product URL — no need to click into each product.',
    params: {
      maxSeconds:  'number (optional) — how long to scroll, default 60, max 60',
      maxProducts: 'number (optional) — how many products to return, default 10, max 50',
    },
  },
];

export function getToolDescriptions(persona?: PersonaConfig): string {
  const tools: readonly ToolDefinition[] =
    persona?.allowBrowsing ? [...CORE_TOOLS, ...BROWSER_TOOLS] : CORE_TOOLS;

  return tools
    .map((t) => `- ${t.name}: ${t.description}\n  params: ${JSON.stringify(t.params, null, 2)}`)
    .join('\n\n');
}
