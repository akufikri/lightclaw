import { t } from '../core/i18n.js';

// ─── ANSI codes ────────────────────────────────────────────────────────────────

const A = {
  reset:    '\x1b[0m',
  bold:     '\x1b[1m',
  dim:      '\x1b[2m',
  // standard
  red:      '\x1b[31m',
  green:    '\x1b[32m',
  yellow:   '\x1b[33m',
  magenta:  '\x1b[35m',
  cyan:     '\x1b[36m',
  // bright
  bRed:     '\x1b[91m',
  bGreen:   '\x1b[92m',
  bYellow:  '\x1b[93m',
  bMagenta: '\x1b[95m',
  bCyan:    '\x1b[96m',
  bWhite:   '\x1b[97m',
  gray:     '\x1b[90m',
} as const;

type Color = keyof typeof A;

export const col  = (c: Color, s: string) => `${A[c]}${s}${A.reset}`;
const bold = (s: string) => `${A.bold}${s}${A.reset}`;
const dim  = (s: string) => `${A.dim}${A.gray}${s}${A.reset}`;

/** Visible length — strips all ANSI escape codes */
const vis = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').length;

// ─── Interactive selector ──────────────────────────────────────────────────────

export type SelectItem =
  | { type: 'item'; label: string; icon?: string; sub?: string; value?: string }
  | { type: 'sep';  label: string };

/**
 * Arrow-key interactive menu. Returns the index of the selected item
 * in the `items` array, or null if user pressed ESC / Ctrl+C.
 *
 * Supports:
 *   ↑ / ↓  — move cursor
 *   Enter  — confirm
 *   ESC    — cancel (returns null)
 *   Ctrl+C — exit process
 */
export async function promptSelect(items: SelectItem[]): Promise<number | null> {
  const selectable = items.reduce<number[]>((acc, item, i) => {
    if (item.type === 'item') acc.push(i);
    return acc;
  }, []);

  if (selectable.length === 0) return null;

  let cur = 0; // index into selectable[]

  // Build rendered lines (one string per terminal line)
  const buildLines = (): string[] => {
    const out: string[] = [];
    for (const [i, item] of items.entries()) {
      if (item.type === 'sep') {
        out.push(''); // blank line before section header
        out.push(`  ${A.dim}${A.gray}── ${item.label} ${'─'.repeat(Math.max(0, 38 - item.label.length))}${A.reset}`);
      } else {
        const active  = selectable[cur] === i;
        const cursor  = active ? `${A.bCyan}❯${A.reset}` : ' ';
        const lbl     = active ? `${A.bold}${item.label}${A.reset}` : item.label;
        const iconStr = item.icon ? `${item.icon}  ` : '   ';
        const subStr  = item.sub  ? `  ${A.dim}${A.gray}${item.sub}${A.reset}` : '';
        out.push(`  ${cursor} ${iconStr}${lbl}${subStr}`);
      }
    }
    out.push(''); // trailing blank
    return out;
  };

  // Print lines and return count so we can erase later
  const printLines = (lines: string[]): number => {
    for (const l of lines) process.stdout.write(l + '\n');
    return lines.length;
  };

  let lineCount = printLines(buildLines());

  return new Promise<number | null>((resolve) => {
    const wasTTY = process.stdin.isTTY;
    if (wasTTY) process.stdin.setRawMode(true);
    process.stdin.resume();

    const cleanup = () => {
      process.stdin.removeListener('data', onKey);
      if (wasTTY) process.stdin.setRawMode(false);
      process.stdin.pause();
    };

    const redraw = () => {
      process.stdout.write(`\x1b[${lineCount}A\x1b[0J`);
      lineCount = printLines(buildLines());
    };

    const onKey = (buf: Buffer) => {
      const key = buf.toString();

      if (key === '\x1b[A') { // ↑
        cur = (cur - 1 + selectable.length) % selectable.length;
        redraw();
      } else if (key === '\x1b[B') { // ↓
        cur = (cur + 1) % selectable.length;
        redraw();
      } else if (key === '\r' || key === '\n') { // Enter
        cleanup();
        resolve(selectable[cur] ?? null);
      } else if (key === '\x1b') { // ESC
        cleanup();
        resolve(null);
      } else if (key === '\x03') { // Ctrl+C
        cleanup();
        process.exit(0);
      }
    };

    process.stdin.on('data', onKey);
  });
}

// ─── Box drawing ──────────────────────────────────────────────────────────────

const W = 52; // inner content width

const TOP     = `  ╭${'─'.repeat(W + 2)}╮`;
const BOTTOM  = `  ╰${'─'.repeat(W + 2)}╯`;
const EMPTY   = `  │ ${' '.repeat(W)} │`;
const DIVIDER = `  ├${'─'.repeat(W + 2)}┤`;

function topLabeled(label: string, color: Color = 'gray'): string {
  const inner = ` ${label} `;
  const rest  = '─'.repeat(Math.max(0, W + 2 - inner.length));
  return `  ╭${col(color, `─${inner}`)}${rest}╮`;
}

function row(content: string): string {
  const padding = Math.max(0, W - vis(content));
  return `  │ ${content}${' '.repeat(padding)} │`;
}

// ─── Banner ───────────────────────────────────────────────────────────────────

export function printBanner(meta?: { provider?: string | undefined; model?: string | undefined }): void {
  const titleLeft  = `${A.bold}${A.bCyan}LIGHTCLAW${A.reset}`;
  const titleRight = dim('v0.1.0');
  const titlePad   = W - vis('LIGHTCLAW') - vis('v0.1.0');
  const titleLine  = `${titleLeft}${' '.repeat(titlePad)}${titleRight}`;

  const mem     = process.memoryUsage();
  const rss     = (mem.rss / 1024 / 1024).toFixed(1);
  const heapU   = (mem.heapUsed / 1024 / 1024).toFixed(1);
  const heapT   = (mem.heapTotal / 1024 / 1024).toFixed(1);
  const memLine =
    `${dim('RSS:')} ${col('bGreen', rss + ' MB')}` +
    `  ${dim('·')}  ` +
    `${dim('Heap:')} ${col('bYellow', heapU + ' MB')} ${dim('/')} ${dim(heapT + ' MB')}`;

  console.log('');
  console.log(TOP);
  console.log(EMPTY);
  console.log(row(titleLine));
  console.log(row(memLine));

  if (meta?.provider) {
    const prov = `${dim(t('providerLabel') + ':')}  ${col('bCyan', meta.provider)}`;
    const mod  = `${dim(t('modelLabelShort') + ':')}  ${col('bCyan', meta.model ?? '—')}`;
    const gap  = W - vis(t('providerLabel') + ':') - 2 - meta.provider.length
                   - 4
                   - vis(t('modelLabelShort') + ':') - 2 - (meta.model ?? '—').length;
    const provLine = `${prov}${' '.repeat(Math.max(2, gap))}${mod}`;
    console.log(EMPTY);
    console.log(row(provLine));
  }

  console.log(EMPTY);
  console.log(BOTTOM);
  console.log('');
}

// ─── Spinner ──────────────────────────────────────────────────────────────────

const SPIN: Record<string, string[]> = {
  planning:   ['⣾', '⣽', '⣻', '⢿', '⡿', '⣟', '⣯', '⣷'],
  executing:  ['◐', '◓', '◑', '◒'],
  validating: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
  default:    ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
};

const SPIN_COLOR: Record<string, Color> = {
  planning:   'bMagenta',
  executing:  'bYellow',
  validating: 'bCyan',
};

let _timer: ReturnType<typeof setInterval> | null = null;
let _frame = 0;
let _phase = 'default';

export function startSpinner(label: string, phase = 'default'): void {
  stopSpinner();
  _frame = 0;
  _phase = phase;
  _timer = setInterval(() => {
    const frames = SPIN[_phase] ?? SPIN['default']!;
    const f      = frames[_frame % frames.length] ?? '⠋';
    const c      = SPIN_COLOR[_phase] ?? 'bCyan';
    process.stdout.write(`\r  ${col(c, f)}  ${label}   `);
    _frame++;
  }, 80);
}

export function stopSpinner(): void {
  if (_timer) {
    clearInterval(_timer);
    _timer = null;
    process.stdout.write('\r\x1b[K');
  }
}

// ─── Phase display ────────────────────────────────────────────────────────────

const PHASE_LABEL: Record<string, string> = {
  planning:   'Planner',
  executing:  'Executor',
  validating: 'Validator',
};

const PHASE_ICON: Record<string, string> = {
  planning:   '✦',
  executing:  '▶',
  validating: '◎',
};

// Horizontal pipeline shown once at phase_start of "planning"
let _pipelinePrinted = false;

function printPipeline(): void {
  if (_pipelinePrinted) return;
  _pipelinePrinted = true;

  const arrow = dim(' ──── ');
  const planner   = col('bMagenta', bold('Planner'));
  const executor  = col('bYellow',  bold('Executor'));
  const validator = col('bCyan',    bold('Validator'));
  console.log(`  ${planner}${arrow}${executor}${arrow}${validator}`);
  console.log('');
}

export function printPhaseStart(phase: 'planning' | 'executing' | 'validating'): void {
  if (phase === 'planning') {
    _pipelinePrinted = false;
    printPipeline();
  }
  const c     = (SPIN_COLOR[phase] ?? 'bCyan') as Color;
  const icon  = PHASE_ICON[phase]  ?? '·';
  const label = PHASE_LABEL[phase] ?? phase;
  startSpinner(`${col(c, icon)}  ${col(c, bold(label))}  ${dim('thinking…')}`, phase);
}

export function printPhaseDone(
  phase: 'planning' | 'executing' | 'validating',
  status: 'success' | 'failed' = 'success',
  detail?: string,
): void {
  stopSpinner();
  const c      = (SPIN_COLOR[phase] ?? 'bCyan') as Color;
  const icon   = PHASE_ICON[phase]  ?? '·';
  const label  = PHASE_LABEL[phase] ?? phase;
  const tick   = status === 'success' ? col('bGreen', '✓') : col('bRed', '✗');
  const detStr = detail ? `  ${dim(detail)}` : '';
  console.log(`  ${col(c, icon)}  ${col(c, bold(label.padEnd(10)))}  ${tick}${detStr}`);
}

export function printStepStart(action: string, index: number, total: number): void {
  stopSpinner();
  const tag = dim(`[${index + 1}/${total}]`);
  startSpinner(`  ${tag}  ${action}`, 'executing');
}

export function printStepDone(
  action: string,
  index: number,
  total: number,
  status: 'success' | 'failed',
  error?: string,
): void {
  stopSpinner();
  const tick   = status === 'success' ? col('bGreen', '✓') : col('bRed', '✗');
  const tag    = dim(`[${index + 1}/${total}]`);
  const errStr = error ? `  ${col('bRed', '— ' + error)}` : '';
  console.log(`       ${tick}  ${tag}  ${action}${errStr}`);
}

// ─── Result ───────────────────────────────────────────────────────────────────

export function printResult(reason: string, _status: 'success' | 'failed'): void {
  console.log('');
  const indent = '  '; // consistent left indent
  const limit  = 68;   // soft line-wrap width

  const wrapParagraph = (para: string): void => {
    const words = para.split(' ');
    let buf = '';
    for (const word of words) {
      const candidate = buf ? `${buf} ${word}` : word;
      if (candidate.length > limit) {
        if (buf) console.log(`${indent}${buf}`);
        buf = word;
      } else {
        buf = candidate;
      }
    }
    if (buf) console.log(`${indent}${buf}`);
  };

  const paragraphs = reason.split(/\n\n+/);
  for (const para of paragraphs) {
    // Handle single newlines within a paragraph (e.g. list items)
    const lines = para.split('\n');
    for (const line of lines) {
      if (line.trim() === '') continue;
      wrapParagraph(line);
    }
    console.log(''); // blank line between paragraphs
  }
}

// ─── Misc ─────────────────────────────────────────────────────────────────────

export function printDivider(): void {
  console.log(dim(`  ${'─'.repeat(W + 4)}`));
}

export function printError(message: string): void {
  console.error('');
  console.error(`  ${col('bRed', '✗')}  ${col('bRed', message)}`);
  console.error('');
}

export function printInfo(message: string): void {
  console.log(`  ${dim('·')}  ${col('gray', message)}`);
}

export function printSessionId(sessionId: string): void {
  const label = col('gray', t('sessionLabel') + ':');
  const badge = `${col('bCyan', sessionId.slice(0, 8))}${dim('…')}`;
  console.log(`  ${label} ${badge}`);
}

export function printChatPrompt(): void {
  process.stdout.write(`\n${col('bCyan', bold('›'))} `);
}

export function printShortcuts(): void {
  const k = (s: string) => col('bCyan', s);
  const d = (s: string) => dim(s);

  console.log('');
  console.log(`  ${d('─'.repeat(54))}`);
  console.log(`  ${k('↑ ↓')} ${d('history')}   ${k('Ctrl+L')} ${d('clear')}   ${k('ESC')} ${d('cancel')}   ${k('Ctrl+C')} ${d('exit')}`);
  console.log(`  ${d('Paste:')} ${k('Ctrl+V')} ${k('Cmd+V')}   ${d('exit chat:')} ${k('exit')}`);
  console.log(`  ${d('─'.repeat(54))}`);
  console.log('');
}
