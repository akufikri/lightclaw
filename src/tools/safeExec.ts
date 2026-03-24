import { readFileSync } from 'node:fs';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { ToolInput, ToolOutput } from '../types/index.js';
import { isUrlAllowed, isPathAllowed } from './whitelist.js';
import { loadPersona } from '../core/persona.js';
import { getPage } from './browserSession.js';

const execAsync = promisify(exec);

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

// ─── openBrowser ──────────────────────────────────────────────────────────────

const OpenBrowserParamsSchema = z.object({
  url: z.string().url(),
});

async function executeOpenBrowser(params: Record<string, unknown>): Promise<ToolOutput> {
  const persona = loadPersona();
  if (!persona.allowBrowsing) {
    return { success: false, error: 'Auto-browser is disabled. Enable it via lclaw persona.' };
  }

  const parsed = OpenBrowserParamsSchema.safeParse(params);
  if (!parsed.success) {
    return { success: false, error: `Invalid openBrowser params: ${parsed.error.message}` };
  }

  const { url } = parsed.data;
  const browser = persona.browser;
  const platform = process.platform;

  let cmd: string;
  if (platform === 'darwin') {
    const appMap: Record<string, string> = {
      chrome: 'Google Chrome', edge: 'Microsoft Edge', firefox: 'Firefox',
    };
    const app = appMap[browser];
    cmd = app ? `open -a "${app}" "${url}"` : `open "${url}"`;
  } else if (platform === 'win32') {
    const binMap: Record<string, string> = { chrome: 'chrome', edge: 'msedge', firefox: 'firefox' };
    const bin = binMap[browser];
    cmd = bin ? `start ${bin} "${url}"` : `start "${url}"`;
  } else {
    const binMap: Record<string, string> = { chrome: 'google-chrome', edge: 'microsoft-edge', firefox: 'firefox' };
    const bin = binMap[browser];
    cmd = bin ? `${bin} "${url}"` : `xdg-open "${url}"`;
  }

  try {
    await execAsync(cmd);
    return { success: true, result: `Opened ${url} in ${browser === 'default' ? 'default browser' : browser}` };
  } catch (e) {
    return { success: false, error: `Browser open failed: ${e instanceof Error ? e.message : 'unknown'}` };
  }
}

// ─── Browser automation tools (Playwright) ────────────────────────────────────

function guardBrowsing(): ToolOutput | null {
  if (!loadPersona().allowBrowsing) {
    return { success: false, error: 'Auto-browser is disabled. Enable it via lclaw persona.' };
  }
  return null;
}

async function executeBrowserNavigate(params: Record<string, unknown>): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  const parsed = z.object({ url: z.string().url() }).safeParse(params);
  if (!parsed.success) return { success: false, error: parsed.error.message };
  try {
    const page = await getPage();
    await page.goto(parsed.data.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    // Wait for network to quiet down — important for SPAs that lazy-load content
    try { await page.waitForLoadState('networkidle', { timeout: 8_000 }); } catch { /* ignore timeout */ }
    await page.waitForTimeout(2000); // extra render time for heavy SPAs
    const title   = await page.title();
    const content = await page.evaluate(() =>
      (document.body as HTMLElement).innerText.replace(/\s+/g, ' ').trim()
    );
    return { success: true, result: { title, url: parsed.data.url, content: content.slice(0, 6000) } };
  } catch (e) { return { success: false, error: `Navigate failed: ${e instanceof Error ? e.message : String(e)}` }; }
}

async function executeBrowserGetContent(): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  try {
    const page    = await getPage();
    const title   = await page.title();
    const url     = page.url();
    const content = await page.evaluate(() =>
      (document.body as HTMLElement).innerText.replace(/\s+/g, ' ').trim()
    );
    return { success: true, result: { title, url, content: content.slice(0, 6000) } };
  } catch (e) { return { success: false, error: String(e) }; }
}

async function executeBrowserClick(params: Record<string, unknown>): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  const parsed = z.object({
    selector: z.string().min(1).optional(),
    text:     z.string().min(1).optional(),
    role:     z.string().min(1).optional(),
  }).safeParse(params);
  if (!parsed.success) return { success: false, error: parsed.error.message };

  const { selector, text, role } = parsed.data;
  if (!selector && !text && !role) {
    return { success: false, error: 'Provide at least one of: selector, text, or role' };
  }

  try {
    const page = await getPage();
    const TIMEOUT = 15_000;

    // 1. Try CSS selector
    if (selector) {
      try {
        await page.click(selector, { timeout: TIMEOUT });
        await page.waitForTimeout(1500);
        return { success: true, result: `Clicked: ${selector}` };
      } catch { /* fall through */ }
    }

    // 2. Try by role (button/link)
    if (role) {
      try {
        await page.getByRole(role as Parameters<typeof page.getByRole>[0]).first().click({ timeout: TIMEOUT });
        await page.waitForTimeout(1500);
        return { success: true, result: `Clicked role="${role}"` };
      } catch { /* fall through */ }
    }

    // 3. Try by visible text
    if (text) {
      try {
        await page.getByText(text, { exact: false }).first().click({ timeout: TIMEOUT });
        await page.waitForTimeout(1500);
        return { success: true, result: `Clicked element with text: ${text}` };
      } catch { /* fall through */ }
    }

    return { success: false, error: `Could not find clickable element (selector=${selector ?? '-'}, text=${text ?? '-'}, role=${role ?? '-'})` };
  } catch (e) { return { success: false, error: `Click failed: ${e instanceof Error ? e.message : String(e)}` }; }
}

async function executeBrowserPressKey(params: Record<string, unknown>): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  const parsed = z.object({
    key:      z.string().min(1),            // e.g. "Enter", "Tab", "Escape"
    selector: z.string().min(1).optional(), // focus this element first if provided
  }).safeParse(params);
  if (!parsed.success) return { success: false, error: parsed.error.message };
  try {
    const page = await getPage();
    if (parsed.data.selector) {
      await page.focus(parsed.data.selector, { timeout: 10_000 });
    }
    await page.keyboard.press(parsed.data.key);
    await page.waitForTimeout(2000);
    const content = await page.evaluate(() =>
      (document.body as HTMLElement).innerText.replace(/\s+/g, ' ').trim()
    );
    return { success: true, result: { pressed: parsed.data.key, content: content.slice(0, 4000) } };
  } catch (e) { return { success: false, error: `Key press failed: ${e instanceof Error ? e.message : String(e)}` }; }
}

async function executeBrowserWaitFor(params: Record<string, unknown>): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  const parsed = z.object({
    selector:    z.string().min(1).optional(),
    placeholder: z.string().min(1).optional(),
    timeout:     z.number().min(500).max(30_000).default(12_000),
  }).safeParse(params);
  if (!parsed.success) return { success: false, error: parsed.error.message };
  if (!parsed.data.selector && !parsed.data.placeholder) {
    return { success: false, error: 'Provide selector or placeholder' };
  }
  try {
    const page = await getPage();
    const t = parsed.data.timeout;

    if (parsed.data.placeholder) {
      try {
        await page.getByPlaceholder(parsed.data.placeholder, { exact: false }).first().waitFor({ timeout: t });
        return { success: true, result: `Element with placeholder "${parsed.data.placeholder}" is visible` };
      } catch { /* fall through to selector */ }
    }

    if (parsed.data.selector) {
      await page.waitForSelector(parsed.data.selector, { timeout: t });
      return { success: true, result: `Element visible: ${parsed.data.selector}` };
    }

    return { success: false, error: 'Element not found within timeout' };
  } catch (e) { return { success: false, error: `WaitFor failed: ${e instanceof Error ? e.message : String(e)}` }; }
}

async function executeBrowserType(params: Record<string, unknown>): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  const parsed = z.object({
    text:        z.string(),
    selector:    z.string().min(1).optional(),
    placeholder: z.string().min(1).optional(),
    label:       z.string().min(1).optional(),
  }).safeParse(params);
  if (!parsed.success) return { success: false, error: parsed.error.message };

  const { text, selector, placeholder, label } = parsed.data;
  if (!selector && !placeholder && !label) {
    return { success: false, error: 'Provide at least one of: selector, placeholder, or label' };
  }

  try {
    const page = await getPage();
    const TIMEOUT = 15_000;

    // 1. By placeholder text (most reliable for search boxes)
    if (placeholder) {
      try {
        await page.getByPlaceholder(placeholder, { exact: false }).first().fill(text, { timeout: TIMEOUT });
        return { success: true, result: `Typed "${text}" into placeholder="${placeholder}"` };
      } catch { /* fall through */ }
    }

    // 2. By label
    if (label) {
      try {
        await page.getByLabel(label, { exact: false }).first().fill(text, { timeout: TIMEOUT });
        return { success: true, result: `Typed "${text}" into label="${label}"` };
      } catch { /* fall through */ }
    }

    // 3. By CSS selector
    if (selector) {
      try {
        await page.fill(selector, text, { timeout: TIMEOUT });
        return { success: true, result: `Typed "${text}" into ${selector}` };
      } catch { /* fall through */ }
    }

    // 4. Last resort: any visible text input / search input
    try {
      const inputSel = 'input[type="search"], input[type="text"], input:not([type])';
      await page.locator(inputSel).first().fill(text, { timeout: TIMEOUT });
      return { success: true, result: `Typed "${text}" into first available input` };
    } catch { /* fall through */ }

    return { success: false, error: `Could not find input field (placeholder=${placeholder ?? '-'}, label=${label ?? '-'}, selector=${selector ?? '-'})` };
  } catch (e) { return { success: false, error: `Type failed: ${e instanceof Error ? e.message : String(e)}` }; }
}

async function executeBrowserScroll(params: Record<string, unknown>): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  const parsed = z.object({ direction: z.enum(['down', 'up']).default('down'), amount: z.number().default(500) }).safeParse(params);
  if (!parsed.success) return { success: false, error: parsed.error.message };
  try {
    const page = await getPage();
    const y = parsed.data.direction === 'down' ? parsed.data.amount : -parsed.data.amount;
    await page.evaluate((dy) => window.scrollBy(0, dy), y);
    await page.waitForTimeout(800);
    const content = await page.evaluate(() =>
      (document.body as HTMLElement).innerText.replace(/\s+/g, ' ').trim()
    );
    return { success: true, result: { scrolled: parsed.data.direction, content: content.slice(0, 4000) } };
  } catch (e) { return { success: false, error: String(e) }; }
}

// ─── browserGetCurrentUrl ─────────────────────────────────────────────────────

async function executeBrowserGetCurrentUrl(): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  try {
    const page  = await getPage();
    const url   = page.url();
    const title = await page.title();
    return { success: true, result: { url, title } };
  } catch (e) { return { success: false, error: String(e) }; }
}

// ─── browserCollectProducts ───────────────────────────────────────────────────
// Scrolls for up to maxSeconds, harvests product name+price from any e-commerce
// page, deduplicates, then returns the list sorted cheapest → most expensive.

async function executeBrowserCollectProducts(params: Record<string, unknown>): Promise<ToolOutput> {
  const guard = guardBrowsing(); if (guard) return guard;
  const parsed = z.object({
    maxSeconds:  z.number().min(5).max(60).default(60),
    maxProducts: z.number().min(1).max(50).default(10),
  }).safeParse(params);
  if (!parsed.success) return { success: false, error: parsed.error.message };

  const { maxSeconds, maxProducts } = parsed.data;

  try {
    const page     = await getPage();
    const deadline = Date.now() + maxSeconds * 1_000;

    // Wait for initial content load
    await page.waitForTimeout(2000);

    // name → { price, url }
    const collected = new Map<string, { price: number; url: string }>();

    const harvest = async (): Promise<void> => {
      const pageOrigin = new URL(page.url()).origin;
      const rows = await page.evaluate(
        (origin): Array<{ name: string; priceRaw: string; url: string }> => {
          const out: Array<{ name: string; priceRaw: string; url: string }> = [];

          const allEls = Array.from(document.querySelectorAll('*'));
          for (const el of allEls) {
            const text = (el as HTMLElement).innerText ?? '';
            if (!text || text.length > 80) continue;

            const priceMatch = text.match(/Rp[\s]?([\d.,]+)/i);
            if (!priceMatch) continue;

            const priceClean = priceMatch[1]?.replace(/\./g, '').replace(',', '.') ?? '';
            const priceNum = parseFloat(priceClean);
            if (!isFinite(priceNum) || priceNum < 100) continue;

            // Walk up to find a card ancestor
            let card: Element | null = el;
            for (let i = 0; i < 8; i++) {
              if (!card?.parentElement) break;
              card = card.parentElement;
              const cls = (card as HTMLElement).className ?? '';
              if (/card|item|product|listing|result/i.test(cls) || card.tagName === 'LI' || card.tagName === 'ARTICLE') break;
            }
            if (!card) continue;

            // Product name
            const nameEl =
              card.querySelector('[class*="name" i], [class*="title" i], [data-testid*="name" i], h3, h2, h1') ??
              card.querySelector('a');
            const name = (nameEl as HTMLElement | null)?.innerText?.replace(/\s+/g, ' ').trim() ?? '';
            if (!name || name.length < 3 || name.length > 200) continue;

            // Product URL — prefer the deepest <a> with an href pointing to the same origin
            let url = '';
            const anchors = Array.from(card.querySelectorAll('a[href]')) as HTMLAnchorElement[];
            for (const a of anchors) {
              const href = a.href;
              if (href && (href.startsWith(origin) || href.startsWith('/'))) {
                // Prefer links that look like product detail pages (contain /p/ or long path)
                if (!url || href.length > url.length) url = href;
              }
            }

            out.push({ name, priceRaw: priceMatch[1] ?? '', url });
          }
          return out;
        },
        pageOrigin,
      );

      for (const { name, priceRaw, url } of rows) {
        if (collected.has(name)) continue;
        const n = parseFloat(priceRaw.replace(/\./g, '').replace(',', '.'));
        if (isFinite(n) && n >= 100) collected.set(name, { price: n, url });
      }
    };

    // Scroll loop
    while (Date.now() < deadline && collected.size < maxProducts) {
      await harvest();
      if (collected.size >= maxProducts) break;
      await page.evaluate(() => window.scrollBy(0, 700));
      await page.waitForTimeout(1200);
    }

    // Final harvest after last scroll
    await harvest();

    const sorted = Array.from(collected.entries())
      .sort(([, a], [, b]) => a.price - b.price)
      .slice(0, maxProducts)
      .map(([name, { price, url }], idx) => ({
        rank: idx + 1,
        name,
        price: `Rp ${price.toLocaleString('id-ID')}`,
        ...(url ? { url } : {}),
      }));

    if (sorted.length === 0) {
      return { success: false, error: 'No products with prices found on this page. Try navigating to a search results page first.' };
    }

    return { success: true, result: { found: sorted.length, products: sorted } };
  } catch (e) { return { success: false, error: `CollectProducts failed: ${e instanceof Error ? e.message : String(e)}` }; }
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

export async function safeExec(tool: ToolInput): Promise<ToolOutput> {
  switch (tool.name) {
    case 'fetch':            return executeFetch(tool.params);
    case 'readFile':         return executeReadFile(tool.params);
    case 'calculate':        return executeCalculate(tool.params);
    case 'openBrowser':      return executeOpenBrowser(tool.params);
    case 'browserNavigate':  return executeBrowserNavigate(tool.params);
    case 'browserGetContent':return executeBrowserGetContent();
    case 'browserClick':     return executeBrowserClick(tool.params);
    case 'browserType':      return executeBrowserType(tool.params);
    case 'browserScroll':    return executeBrowserScroll(tool.params);
    case 'browserPressKey':        return executeBrowserPressKey(tool.params);
    case 'browserWaitFor':         return executeBrowserWaitFor(tool.params);
    case 'browserGetCurrentUrl':   return executeBrowserGetCurrentUrl();
    case 'browserCollectProducts': return executeBrowserCollectProducts(tool.params);
  }
}
