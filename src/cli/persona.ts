import { createInterface } from 'node:readline';
import { loadPersona, savePersona, type PersonaConfig } from '../core/persona.js';
import { t } from '../core/i18n.js';
import { printBanner } from './terminal.js';

// ─── ANSI ─────────────────────────────────────────────────────────────────────

const R    = '\x1b[0m';
const BOLD = '\x1b[1m';
const CYNB = '\x1b[96m';
const GREEN= '\x1b[92m';
const GRAY = '\x1b[90m';
const DIM  = '\x1b[2m';
const YELL = '\x1b[93m';

const b   = (s: string) => `${BOLD}${s}${R}`;
const c   = (s: string) => `${CYNB}${s}${R}`;
const g   = (s: string) => `${GREEN}${s}${R}`;
const dim = (s: string) => `${DIM}${GRAY}${s}${R}`;
const y   = (s: string) => `${YELL}${s}${R}`;

// ─── RL helpers ───────────────────────────────────────────────────────────────

function makeRL() {
  return createInterface({ input: process.stdin, output: process.stdout });
}

async function ask(rl: ReturnType<typeof makeRL>, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, (a) => resolve(a.trim())));
}

async function pickOption(
  rl: ReturnType<typeof makeRL>,
  count: number,
  defaultIndex = 0,
  min = 0,
): Promise<number> {
  while (true) {
    const raw = await ask(rl, `\n  ${b(t('enterNumber'))} ${dim(`[${defaultIndex}]`)}: `);
    const n   = raw === '' ? defaultIndex : parseInt(raw, 10);
    if (!isNaN(n) && n >= min && n <= count) return n;
    console.log(`  \x1b[91m✗\x1b[0m  ${min}–${count}`);
  }
}

// ─── Display helpers ──────────────────────────────────────────────────────────

const TONE_LABEL: Record<PersonaConfig['tone'], string> = {
  assertive: 'Tegas',
  formal:    'Formal',
  casual:    'Santai',
  expert:    'Ahli',
  friendly:  'Bersahabat',
};

const TONE_DESC: Record<PersonaConfig['tone'], string> = {
  assertive: 'langsung, percaya diri, tanpa basa-basi',
  formal:    'profesional, sopan, terstruktur',
  casual:    'percakapan biasa, ringan, mudah dipahami',
  expert:    'teknis, mendalam, asumsi keahlian tinggi',
  friendly:  'hangat, mendukung, mudah didekati (default)',
};

const LENGTH_LABEL: Record<PersonaConfig['responseLength'], string> = {
  concise:  'Singkat',
  normal:   'Normal',
  detailed: 'Mendetail',
};

const LENGTH_DESC: Record<PersonaConfig['responseLength'], string> = {
  concise:  'jawaban padat, langsung ke inti',
  normal:   'panjang seimbang (default)',
  detailed: 'komprehensif dengan konteks dan contoh',
};

const FILTER_LABEL: Record<PersonaConfig['contentFilter'], string> = {
  strict:   'Ketat',
  moderate: 'Moderat',
  none:     'Bebas',
};

const FILTER_DESC: Record<PersonaConfig['contentFilter'], string> = {
  strict:   'ramah keluarga, hindari topik sensitif',
  moderate: 'standar sesuai (default)',
  none:     'tanpa pembatasan konten',
};

const BROWSER_LABEL: Record<PersonaConfig['browser'], string> = {
  default: 'Default sistem',
  chrome:  'Google Chrome',
  edge:    'Microsoft Edge',
  firefox: 'Mozilla Firefox',
};

function printMenu(p: PersonaConfig): void {
  const on  = g('● Aktif  ');
  const off = dim('○ Nonaktif');

  console.log(`\n  ${b('Personalisasi AI')}`);
  console.log(`  ${dim('Nama AI diatur per-agent di menu Integrasi > Telegram > Agent Bot')}\n`);

  console.log(`  ${c('[1]')}  ${b('Gaya Bicara')}        ${y(TONE_LABEL[p.tone])}`);
  console.log(`       ${dim(TONE_DESC[p.tone])}\n`);

  console.log(`  ${c('[2]')}  ${b('Panjang Respons')}    ${y(LENGTH_LABEL[p.responseLength])}`);
  console.log(`       ${dim(LENGTH_DESC[p.responseLength])}\n`);

  console.log(`  ${c('[3]')}  ${b('Filter Konten')}      ${y(FILTER_LABEL[p.contentFilter])}`);
  console.log(`       ${dim(FILTER_DESC[p.contentFilter])}\n`);

  console.log(`  ${c('[4]')}  ${b('Auto-Browser')}       ${p.allowBrowsing ? on : off}`);
  console.log(`       ${dim('AI bisa membuka URL di browser secara otomatis')}\n`);

  if (p.allowBrowsing) {
    console.log(`  ${c('[5]')}  ${b('Browser')}            ${y(BROWSER_LABEL[p.browser])}`);
    console.log(`       ${dim('Browser yang digunakan saat membuka URL')}\n`);
  }

  const instrText = p.customInstruction.trim()
    ? `"${p.customInstruction.slice(0, 50)}${p.customInstruction.length > 50 ? '…' : ''}"`
    : dim('(tidak ada)');
  const instrIdx = p.allowBrowsing ? 6 : 5;
  console.log(`  ${c(`[${instrIdx}]`)}  ${b('Instruksi Kustom')}  ${instrText}`);
  console.log(`       ${dim('Instruksi default untuk semua channel (dapat di-override per agent)')}\n`);

  console.log(`  ${c('[0]')}  ${g('Simpan & Keluar')}`);
}

// ─── Sub-wizards ──────────────────────────────────────────────────────────────

async function pickTone(rl: ReturnType<typeof makeRL>): Promise<PersonaConfig['tone']> {
  const options: PersonaConfig['tone'][] = ['assertive', 'formal', 'casual', 'expert', 'friendly'];
  console.log(`\n  ${b('Pilih gaya bicara:')}`);
  options.forEach((opt, i) => {
    console.log(`  ${c(`[${i + 1}]`)}  ${b(TONE_LABEL[opt].padEnd(12))}  ${dim(TONE_DESC[opt])}`);
  });
  const n = await pickOption(rl, options.length, 5, 1);
  return options[n - 1] ?? 'friendly';
}

async function pickLength(rl: ReturnType<typeof makeRL>): Promise<PersonaConfig['responseLength']> {
  const options: PersonaConfig['responseLength'][] = ['concise', 'normal', 'detailed'];
  console.log(`\n  ${b('Pilih panjang respons:')}`);
  options.forEach((opt, i) => {
    console.log(`  ${c(`[${i + 1}]`)}  ${b(LENGTH_LABEL[opt].padEnd(12))}  ${dim(LENGTH_DESC[opt])}`);
  });
  const n = await pickOption(rl, options.length, 2, 1);
  return options[n - 1] ?? 'normal';
}

async function pickFilter(rl: ReturnType<typeof makeRL>): Promise<PersonaConfig['contentFilter']> {
  const options: PersonaConfig['contentFilter'][] = ['strict', 'moderate', 'none'];
  console.log(`\n  ${b('Pilih filter konten:')}`);
  options.forEach((opt, i) => {
    console.log(`  ${c(`[${i + 1}]`)}  ${b(FILTER_LABEL[opt].padEnd(12))}  ${dim(FILTER_DESC[opt])}`);
  });
  const n = await pickOption(rl, options.length, 2, 1);
  return options[n - 1] ?? 'moderate';
}

async function pickBrowser(rl: ReturnType<typeof makeRL>): Promise<PersonaConfig['browser']> {
  const options: PersonaConfig['browser'][] = ['default', 'chrome', 'edge', 'firefox'];
  console.log(`\n  ${b('Pilih browser:')}`);
  options.forEach((opt, i) => {
    console.log(`  ${c(`[${i + 1}]`)}  ${b(BROWSER_LABEL[opt])}`);
  });
  const n = await pickOption(rl, options.length, 1, 1);
  return options[n - 1] ?? 'default';
}

async function editCustomInstruction(rl: ReturnType<typeof makeRL>, current: string): Promise<string> {
  console.log(`\n  ${b('Instruksi Kustom')}`);
  console.log(`  ${dim('Tulis instruksi yang selalu diikuti AI. Kosongkan untuk menghapus.')}`);
  if (current) console.log(`  ${dim('Saat ini: "' + current + '"')}`);
  const ans = await ask(rl, `\n  Instruksi ${dim('[Enter untuk hapus]')}: `);
  return ans;
}

// ─── Main wizard ──────────────────────────────────────────────────────────────

export async function runPersonaWizard(): Promise<void> {
  printBanner();
  const persona = loadPersona();
  const rl = makeRL();

  try {
    while (true) {
      printMenu(persona);

      const max = persona.allowBrowsing ? 6 : 5;
      const choice = await pickOption(rl, max, 0, 0);

      if (choice === 0) break;

      switch (choice) {
        case 1: persona.tone             = await pickTone(rl);   break;
        case 2: persona.responseLength   = await pickLength(rl); break;
        case 3: persona.contentFilter    = await pickFilter(rl); break;
        case 4:
          persona.allowBrowsing = !persona.allowBrowsing;
          console.log(`\n  ${persona.allowBrowsing ? g('● Auto-browser diaktifkan') : dim('○ Auto-browser dinonaktifkan')}`);
          break;
        case 5:
          if (persona.allowBrowsing) {
            persona.browser = await pickBrowser(rl);
          } else {
            persona.customInstruction = await editCustomInstruction(rl, persona.customInstruction);
          }
          break;
        case 6:
          if (persona.allowBrowsing) {
            persona.customInstruction = await editCustomInstruction(rl, persona.customInstruction);
          }
          break;
      }
    }

    savePersona(persona);
    console.log(`\n  ${g('✓')}  Personalisasi tersimpan.\n`);
    console.log(`  ${dim('Provider dan model dapat diubah di')} ${c('lclaw setup')}\n`);
  } finally {
    rl.close();
  }
}
