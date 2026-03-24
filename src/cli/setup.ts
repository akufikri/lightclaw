import { createInterface } from 'node:readline';
import { generate } from '../llm/llmClient.js';
import { saveConfig, applyConfig, CONFIG_FILE } from '../core/config.js';
import type { LightClawConfig } from '../core/config.js';
import { setLang, getLang, t, type Lang } from '../core/i18n.js';
import { saveSetupToHistory, getSetupHistory, type SetupRecord } from '../core/db.js';
import { printBanner } from './terminal.js';

// ─── ANSI ─────────────────────────────────────────────────────────────────────

const R    = '\x1b[0m';
const BOLD = '\x1b[1m';
const CYAN = '\x1b[36m';
const CYNB = '\x1b[96m';
const GREEN= '\x1b[32m';
const YELL = '\x1b[33m';
const RED  = '\x1b[31m';
const GRAY = '\x1b[90m';
const DIM  = '\x1b[2m';

const b   = (s: string) => `${BOLD}${s}${R}`;
const c   = (s: string) => `${CYNB}${s}${R}`;
const g   = (s: string) => `${GREEN}${s}${R}`;
const y   = (s: string) => `${YELL}${s}${R}`;
const r   = (s: string) => `${RED}${s}${R}`;
const dim = (s: string) => `${DIM}${GRAY}${s}${R}`;

// ─── Provider catalogue ───────────────────────────────────────────────────────

interface ProviderMeta {
  id: LightClawConfig['llm']['provider'];
  label: string;
  note: string;
  needsKey: boolean;
  keyEnv: string;
  keyHint: string;
  defaultModel: string;
  modelOptions: string;
  baseUrlEnv?: string;
  defaultBaseUrl?: string;
}

const PROVIDERS: readonly ProviderMeta[] = [
  {
    id: 'ollama', label: 'Ollama',
    note: 'local, free — no API key needed',
    needsKey: false, keyEnv: '', keyHint: '',
    defaultModel: 'llama3',
    modelOptions: 'llama3 | mistral | qwen2.5 | deepseek-r1',
    baseUrlEnv: 'OLLAMA_BASE_URL', defaultBaseUrl: 'http://localhost:11434',
  },
  {
    id: 'openai', label: 'OpenAI',
    note: 'GPT-4o / GPT-4o-mini — or any OpenAI-compatible API',
    needsKey: true, keyEnv: 'OPENAI_BASE_URL', keyHint: 'sk-...',
    defaultModel: 'gpt-4o-mini',
    modelOptions: 'gpt-4o-mini | gpt-4o | gpt-4-turbo',
    baseUrlEnv: 'OPENAI_BASE_URL', defaultBaseUrl: 'https://api.openai.com/v1',
  },
  {
    id: 'claude', label: 'Claude',
    note: 'Anthropic — claude-sonnet / claude-opus',
    needsKey: true, keyEnv: 'ANTHROPIC_API_KEY', keyHint: 'sk-ant-...',
    defaultModel: 'claude-sonnet-4-6',
    modelOptions: 'claude-sonnet-4-6 | claude-opus-4-6 | claude-haiku-4-5-20251001',
  },
  {
    id: 'gemini', label: 'Gemini',
    note: 'Google AI — gemini-2.0-flash / gemini-1.5-pro',
    needsKey: true, keyEnv: 'GEMINI_API_KEY', keyHint: 'AIza...',
    defaultModel: 'gemini-2.0-flash',
    modelOptions: 'gemini-2.0-flash | gemini-1.5-flash | gemini-1.5-pro',
  },
  {
    id: 'qwen', label: 'Qwen',
    note: 'Alibaba DashScope',
    needsKey: true, keyEnv: 'QWEN_API_KEY', keyHint: 'sk-...',
    defaultModel: 'qwen-turbo',
    modelOptions: 'qwen-turbo | qwen-plus | qwen-max',
  },
];

// ─── Readline helpers ─────────────────────────────────────────────────────────

function makeRL() {
  return createInterface({ input: process.stdin, output: process.stdout });
}

async function ask(rl: ReturnType<typeof makeRL>, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, (a) => resolve(a.trim())));
}

async function askWithDefault(
  rl: ReturnType<typeof makeRL>,
  label: string,
  defaultVal: string,
): Promise<string> {
  const ans = await ask(rl, `  ${label} ${dim(`[${defaultVal}]`)}: `);
  return ans || defaultVal;
}

async function askSecret(label: string, hint: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(`  ${label} ${dim(`(${hint})`)}  ${dim('[Ctrl+V / Cmd+V to paste]')}: `);
    // Enable bracketed paste so Ctrl+V / terminal paste works in raw mode
    process.stdout.write('\x1b[?2004h');
    const stdin = process.stdin;
    stdin.resume();
    stdin.setRawMode(true);
    stdin.setEncoding('utf-8');
    let value = '';
    let buf = '';

    const finish = () => {
      stdin.setRawMode(false);
      stdin.removeListener('data', onData);
      process.stdout.write('\x1b[?2004l\n'); // disable bracketed paste
      resolve(value);
    };

    const addChars = (text: string) => {
      for (const ch of text) {
        const cp = ch.codePointAt(0) ?? 0;
        if (cp >= 0x20 && cp !== 0x7f) { value += ch; process.stdout.write('*'); }
      }
    };

    const onData = (chunk: string) => {
      buf += chunk;
      let i = 0;
      while (i < buf.length) {
        // Bracketed paste sequence
        if (buf.startsWith('\x1b[200~', i)) {
          const end = buf.indexOf('\x1b[201~', i + 6);
          if (end === -1) break; // incomplete — wait for rest
          const pasted = buf.slice(i + 6, end).replace(/[\r\n]/g, '');
          addChars(pasted);
          i = end + 6;
          continue;
        }
        const ch = buf[i]!;
        i++;
        if (ch === '\r' || ch === '\n') { buf = ''; finish(); return; }
        else if (ch === '\u0003') { process.stdout.write('\x1b[?2004l\n'); process.exit(0); } // Ctrl+C
        else if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) { value = value.slice(0, -1); process.stdout.write('\b \b'); }
        } else if (ch === '\x1b') {
          // Skip other escape sequences (arrow keys etc.)
          if (buf[i] === '[') {
            while (i < buf.length && !/[A-Za-z~]/.test(buf[i]!)) i++;
            if (i < buf.length) i++;
          }
        } else {
          addChars(ch);
        }
      }
      buf = buf.slice(i);
    };
    stdin.on('data', onData);
  });
}

async function pickOption(
  rl: ReturnType<typeof makeRL>,
  count: number,
  defaultIndex = 1,
  min = 1,
): Promise<number> {
  while (true) {
    const raw = await ask(rl, `\n  ${b(t('enterNumber'))} ${dim(`[${defaultIndex}]`)}: `);
    const n = raw === '' ? defaultIndex : parseInt(raw, 10);
    if (!isNaN(n) && n >= min && n <= count) return n;
    console.log(`  ${r('✗')}  ${min}–${count}`);
  }
}

// ─── Connection test ──────────────────────────────────────────────────────────

async function testConnection(): Promise<boolean> {
  process.stdout.write(`\n  ${CYAN}⠋${R}  ${t('testingConn')}`);
  try {
    await generate([
      { role: 'system', content: 'Reply with exactly: OK' },
      { role: 'user', content: 'ping' },
    ]);
    process.stdout.write(`\r  ${g('✓')}  ${t('connOk')}                    \n`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stdout.write(`\r  ${r('✗')}  ${t('connFail')}: ${msg}\n`);
    return false;
  }
}

// ─── Restore from history ─────────────────────────────────────────────────────

async function restoreFromHistory(rec: SetupRecord, lang: Lang): Promise<void> {
  const config: LightClawConfig = {
    llm: {
      provider: rec.provider as LightClawConfig['llm']['provider'],
      model: rec.model,
      ...(rec.baseUrl ? { baseUrl: rec.baseUrl } : {}),
      ...(rec.apiKey  ? { apiKey:  rec.apiKey  } : {}),
    },
    server: { port: rec.port },
    language: lang,
  };

  applyConfig(config);
  const ok = await testConnection();

  if (!ok) {
    console.log(`  ${dim(t('setupAgain'))}\n`);
  }

  saveConfig(config);
  saveSetupToHistory({
    provider: config.llm.provider,
    model: config.llm.model,
    ...(config.llm.baseUrl !== undefined ? { baseUrl: config.llm.baseUrl } : {}),
    ...(config.llm.apiKey  !== undefined ? { apiKey:  config.llm.apiKey  } : {}),
    port: config.server.port,
    language: config.language,
  });
  printSaved(config);
}

// ─── Wizard ───────────────────────────────────────────────────────────────────

export async function runSetupWizard(isReconfigure = false): Promise<void> {
  // Show banner first (language-neutral at this point)
  printBanner();
  console.log(`  ${b(t('setupTitle'))}`);
  console.log(`  ${isReconfigure ? y(t('setupReconfig')) : dim(t('setupFirst'))}\n`);

  const rl = makeRL();

  try {
    // ── Step 0: Language selection (first-time only) ─────────────────────────
    let lang: Lang;
    if (isReconfigure) {
      lang = getLang(); // already applied by applyConfig() in CLI entry
    } else {
      console.log(b(t('step0Title')));
      console.log(`  ${c('[1]')}  ${b('Indonesia')}`);
      console.log(`  ${c('[2]')}  ${b('English')}`);
      const langChoice = await pickOption(rl, 2, 1);
      lang = langChoice === 1 ? 'id' : 'en';
      setLang(lang);
      console.log('');
    }

    // ── History: offer to restore a previous setup ───────────────────────────
    const history = getSetupHistory(10);
    if (history.length > 0) {
      console.log(`${b(t('historyTitle'))} ${dim(`(${history.length})`)}:`);
      history.forEach((rec, i) => {
        const date = rec.createdAt.slice(0, 16).replace('T', ' ');
        const url  = rec.baseUrl ? `  ${dim(rec.baseUrl)}` : '';
        console.log(`  ${c(`[${i + 1}]`)}  ${b(rec.provider.padEnd(8))}  ${rec.model.padEnd(26)}${url}  ${dim(date)}`);
      });
      console.log(`  ${c('[0]')}  ${dim(t('historySkip'))}\n`);

      const choice = await pickOption(rl, history.length, 0, 0);
      if (choice > 0) {
        const rec = history[choice - 1]!;
        await restoreFromHistory(rec, lang);
        return;
      }
      console.log('');
    }

    // ── Step 1: Choose provider ──────────────────────────────────────────────
    console.log(b(t('step1Title')));
    PROVIDERS.forEach((p, i) => {
      console.log(`  ${c(`[${i + 1}]`)}  ${b(p.label.padEnd(8))}  ${dim(p.note)}`);
    });

    const provChoice = await pickOption(rl, PROVIDERS.length, 1);
    const meta = PROVIDERS[provChoice - 1]!;

    let model = '';
    let baseUrl: string | undefined;
    let apiKey: string | undefined;

    // ── Step 2: Provider config ──────────────────────────────────────────────
    console.log(`\n${b(`${t('step2Title')} ${meta.label} config:`)}`);

    if (meta.id === 'ollama') {
      baseUrl = await askWithDefault(rl, t('ollamaUrl'), meta.defaultBaseUrl!);
      model   = await askWithDefault(rl, `${t('modelLabel')}  ${dim(meta.modelOptions + ' | …')}`, meta.defaultModel);
      console.log(`\n  ${dim(t('tipOllamaPull', { model }))}`);
    } else {
      rl.close();
      apiKey = await askSecret(`${meta.label} API key`, meta.keyHint);
      const rl2 = makeRL();

      // Optional custom base URL (for OpenAI-compatible providers like SumoPod, Azure, etc.)
      if (meta.baseUrlEnv) {
        const urlHint = dim(`default: ${meta.defaultBaseUrl}  e.g. https://ai.sumopod.com/v1`);
        const entered = await ask(rl2, `  ${t('customBaseUrl')}  ${urlHint}: `);
        if (entered) baseUrl = entered.replace(/\/$/, ''); // strip trailing slash
      }

      model = await askWithDefault(
        rl2,
        `${t('modelLabel')}  ${dim(meta.modelOptions + ' | …')}`,
        meta.defaultModel,
      );
      rl2.close();
    }

    // ── Step 3: Server port ──────────────────────────────────────────────────
    const rl3 = makeRL();
    console.log(`\n${b(t('step3Title'))}`);
    const portStr = await askWithDefault(rl3, t('apiPort'), '3000');
    const port = parseInt(portStr, 10) || 3000;
    rl3.close();

    // ── Build config + test ──────────────────────────────────────────────────
    const config: LightClawConfig = {
      llm: {
        provider: meta.id,
        model,
        ...(baseUrl !== undefined ? { baseUrl } : {}),
        ...(apiKey !== undefined ? { apiKey } : {}),
      },
      server: { port },
      language: lang,
    };

    applyConfig(config);
    const ok = await testConnection();

    if (!ok) {
      if (meta.id === 'ollama') {
        console.log(`\n  ${y('!')}  ${t('startOllama')}`);
        console.log(`  ${y('!')}  ${t('pullModel', { model })}`);
      }
      console.log(`  ${dim(t('setupAgain'))}\n`);
    }

    saveConfig(config);
    saveSetupToHistory({
      provider: config.llm.provider,
      model: config.llm.model,
      ...(config.llm.baseUrl !== undefined ? { baseUrl: config.llm.baseUrl } : {}),
      ...(config.llm.apiKey  !== undefined ? { apiKey:  config.llm.apiKey  } : {}),
      port: config.server.port,
      language: config.language,
    });
    printSaved(config);
  } catch (err) {
    try { rl.close(); } catch { /* already closed */ }
    throw err;
  }
}

function printSaved(config: LightClawConfig): void {
  console.log(`
  ${g('✓')}  ${t('configSaved')} → ${dim(CONFIG_FILE)}
  ${g('✓')}  ${t('setupDone')}

  ${b(t('nextSteps'))}
    ${c('lclaw start')}          ${t('startingServer')} ${config.server.port}
    ${c('lclaw run "..."')}      ${t('taskLabel')}
    ${c('lclaw chat')}           ${t('chatMode').split('—')[0]?.trim() ?? ''}
    ${c('lclaw setup')}          ${t('setupAgain')}

  ${dim(`${t('providerLabel')}: `)}${b(config.llm.provider)}   ${dim(`${t('modelLabelShort')}: `)}${b(config.llm.model)}
`);
}
