/**
 * Playwright browser session — shared within a single task execution.
 * Launched lazily on first use, closed after the task completes.
 *
 * Launch strategy (in order):
 *   1. User-specified browser via persona (chrome / edge / firefox)
 *   2. System Chrome (channel: 'chrome') — headed, visible
 *   3. Playwright bundled Chromium headed — requires full install
 *   4. Fallback: headless (chromium-headless-shell always available)
 */
import { chromium, firefox, type Browser, type Page } from 'playwright';
import { loadPersona } from '../core/persona.js';

let _browser: Browser | null = null;
let _page:    Page    | null = null;

async function launchBrowser(persona: ReturnType<typeof loadPersona>): Promise<Browser> {
  // Firefox is handled separately
  if (persona.browser === 'firefox') {
    return firefox.launch({ headless: false });
  }

  const channelMap: Record<string, 'chrome' | 'msedge'> = {
    chrome: 'chrome',
    edge:   'msedge',
  };
  const preferredChannel = channelMap[persona.browser];

  // Try preferred channel (system browser) first
  if (preferredChannel) {
    try {
      return await chromium.launch({ headless: false, channel: preferredChannel });
    } catch { /* not installed — fall through */ }
  }

  // Try system Chrome (most users have it)
  try {
    return await chromium.launch({ headless: false, channel: 'chrome' });
  } catch { /* Chrome not found */ }

  // Try headed Playwright Chromium (full install)
  try {
    return await chromium.launch({ headless: false });
  } catch { /* only headless shell installed */ }

  // Final fallback: headless (always works with chromium-headless-shell)
  return chromium.launch({ headless: true });
}

export async function getPage(): Promise<Page> {
  if (_page && !_page.isClosed()) return _page;

  const persona = loadPersona();
  if (!persona.allowBrowsing) {
    throw new Error('Auto-browser is disabled. Enable it via lclaw persona.');
  }

  if (!_browser || !_browser.isConnected()) {
    _browser = await launchBrowser(persona);
  }

  const ctx = await _browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 900 },
  });
  _page = await ctx.newPage();
  return _page;
}

export async function closeBrowserSession(): Promise<void> {
  try {
    if (_page && !_page.isClosed()) await _page.close();
    if (_browser && _browser.isConnected()) await _browser.close();
  } catch { /* ignore */ }
  _page    = null;
  _browser = null;
}
