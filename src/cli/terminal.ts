/**
 * Terminal visualization helpers — zero external dependencies.
 * ASCII art provided by user (docs/assets/logo.png converted to ASCII).
 */
import { t } from '../core/i18n.js';

// ─── ANSI codes ────────────────────────────────────────────────────────────────

const A = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
  cyan:   '\x1b[36m',
  cyanB:  '\x1b[96m',
  green:  '\x1b[32m',
  yellow: '\x1b[33m',
  red:    '\x1b[31m',
  gray:   '\x1b[90m',
  white:  '\x1b[97m',
} as const;

function col(color: keyof typeof A, text: string): string {
  return `${A[color]}${text}${A.reset}`;
}

// ─── Banner ───────────────────────────────────────────────────────────────────

export function printBanner(meta?: { provider?: string | undefined; model?: string | undefined }): void {
  console.log('');
  console.log(`  ${A.cyanB}${A.bold}LIGHTCLAW${A.reset}  ${col('gray', 'v0.1.0')}`);
  console.log(`  ${col('gray', '─'.repeat(30))}`);
  console.log(`  ${col('white', t('tagline'))}  ${col('gray', '·')}  ${col('gray', t('taglineSub'))}`);
  if (meta?.provider) {
    console.log(`  ${col('gray', t('providerLabel') + ':')} ${col('cyanB', meta.provider)}  ${col('gray', t('modelLabelShort') + ':')} ${col('cyanB', meta.model ?? '—')}`);
  }
  console.log('');
}

// ─── Spinner ──────────────────────────────────────────────────────────────────

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let _timer: ReturnType<typeof setInterval> | null = null;
let _frame = 0;

export function startSpinner(label: string): void {
  stopSpinner();
  _frame = 0;
  _timer = setInterval(() => {
    const f = FRAMES[_frame % FRAMES.length] ?? '⠋';
    process.stdout.write(`\r  ${col('cyan', f)}  ${label}   `);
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

// ─── Phase / step display ─────────────────────────────────────────────────────

const PHASE_ICONS: Record<string, string> = {
  planning:   '🧠',
  executing:  '⚙️ ',
  validating: '🔍',
};

const PHASE_LABELS: Record<string, string> = {
  planning:   'Planner',
  executing:  'Executor',
  validating: 'Validator',
};

export function printPhaseStart(phase: 'planning' | 'executing' | 'validating'): void {
  startSpinner(`${PHASE_ICONS[phase] ?? '·'}  ${col('bold', PHASE_LABELS[phase] ?? phase)}  thinking...`);
}

export function printPhaseDone(
  phase: 'planning' | 'executing' | 'validating',
  status: 'success' | 'failed' = 'success',
  detail?: string,
): void {
  stopSpinner();
  const statusIcon = status === 'success' ? col('green', '✓') : col('red', '✗');
  const detailStr  = detail ? col('gray', `  ${detail}`) : '';
  console.log(`  ${PHASE_ICONS[phase] ?? '·'}  ${col('bold', PHASE_LABELS[phase] ?? phase)}  ${statusIcon}${detailStr}`);
}

export function printStepStart(action: string, index: number, total: number): void {
  stopSpinner();
  startSpinner(`  ${col('gray', `[${index + 1}/${total}]`)} ${action}`);
}

export function printStepDone(
  action: string,
  index: number,
  total: number,
  status: 'success' | 'failed',
  error?: string,
): void {
  stopSpinner();
  const icon     = status === 'success' ? col('green', '  ✓') : col('red', '  ✗');
  const errStr   = error ? col('red', `  — ${error}`) : '';
  console.log(`${icon}  ${col('gray', `[${index + 1}/${total}]`)} ${action}${errStr}`);
}

// ─── Misc ─────────────────────────────────────────────────────────────────────

export function printDivider(): void {
  console.log(col('gray', '  ─────────────────────────────────────────'));
}

export function printResult(reason: string, status: 'success' | 'failed'): void {
  printDivider();
  const icon = status === 'success' ? '✅' : '❌';
  console.log(`\n  ${icon}  ${col('bold', reason)}\n`);
}

export function printError(message: string): void {
  console.error(`\n  ${col('red', '✗')}  ${col('red', message)}\n`);
}

export function printInfo(message: string): void {
  console.log(`  ${col('gray', '·')}  ${col('gray', message)}`);
}

export function printSessionId(sessionId: string): void {
  console.log(`  ${col('gray', t('sessionLabel') + ':')} ${col('cyanB', sessionId)}\n`);
}

export function printChatPrompt(): void {
  process.stdout.write(`\n${col('cyanB', t('taskLabel'))} › `);
}

export function printShortcuts(): void {
  const k = (s: string) => col('cyan', s);
  console.log(
    `  ${col('gray', '─'.repeat(30))}\n` +
    `  ${k('Ctrl+L')}  clear screen   ${k('Ctrl+C')} / ${k('Ctrl+D')}  exit\n` +
    `  ${k('↑ ↓')}    history        ${k('Ctrl+A')} / ${k('Ctrl+E')}  line start/end\n` +
    `  ${k('Ctrl+K')}  kill to EOL    ${k('Ctrl+U')}  kill to start\n` +
    `  ${col('gray', 'Paste:')} ${k('Ctrl+V')} (Win/Linux)  ${k('Cmd+V')} (macOS)  ${k('Shift+Ins')} (all)\n`,
  );
}
