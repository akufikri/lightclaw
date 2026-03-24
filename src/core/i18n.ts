export const LANGS = ['en', 'id'] as const;
export type Lang = (typeof LANGS)[number];

// ─── Translation map ──────────────────────────────────────────────────────────

export const TRANSLATIONS = {
  en: {
    // Banner
    tagline: 'Lightweight AI Agent',
    taglineSub: 'fast · secure · local-first',

    // Setup wizard
    setupTitle: 'Setup Wizard',
    setupFirst: "First-time setup — let's get you started!",
    setupReconfig: 'Reconfiguring existing setup...',
    step0Title: 'Choose your language / Pilih bahasa:',
    step1Title: 'Step 1 — Choose your AI provider:',
    step2Title: 'Step 2 —',
    step3Title: 'Step 3 — Server config:',
    enterNumber: 'Enter number',
    ollamaUrl: 'Ollama URL',
    customBaseUrl: 'Custom base URL (optional)',
    modelLabel: 'Model',
    apiPort: 'API port',
    testingConn: 'Testing connection...',
    connOk: 'Connection successful!',
    connFail: 'Connection failed',
    configSaved: 'Config saved',
    setupDone: 'Setup complete!',
    nextSteps: 'Next steps:',
    tipOllamaPull: "Tip: run 'ollama pull {model}' if you haven't already.",
    setupAgain: 'run lclaw setup to reconfigure',
    historyTitle: 'Previous configs',
    historySkip: 'Start fresh (new config)',
    historyDeleted: 'Config deleted.',
    historyEmpty: 'No setup history found.',
    startOllama: 'Start Ollama: ollama serve',
    pullModel: 'Pull the model: ollama pull {model}',

    // CLI commands
    requireSetup: 'LightClaw is not configured yet.',
    requireSetupHint: 'Run lclaw setup to get started.',
    chatMode: 'Chat mode — type "exit" or Ctrl+C to quit.',
    goodbye: 'Goodbye! 👋',
    taskLabel: 'Task',
    sessionLabel: 'Session',
    providerLabel: 'Provider',
    modelLabelShort: 'Model',
    startingServer: 'Starting API server on port',
    apiReady: 'API ready',
    taskCompleted: 'Task completed.',
    taskFailed: 'Task failed.',
  },
  id: {
    // Banner
    tagline: 'Agen AI Ringan',
    taglineSub: 'cepat · aman · lokal-first',

    // Setup wizard
    setupTitle: 'Panduan Pengaturan',
    setupFirst: 'Pengaturan pertama kali — mari kita mulai!',
    setupReconfig: 'Mengonfigurasi ulang pengaturan...',
    step0Title: 'Choose your language / Pilih bahasa:',
    step1Title: 'Langkah 1 — Pilih provider AI Anda:',
    step2Title: 'Langkah 2 —',
    step3Title: 'Langkah 3 — Konfigurasi server:',
    enterNumber: 'Masukkan nomor',
    ollamaUrl: 'URL Ollama',
    customBaseUrl: 'Base URL kustom (opsional)',
    modelLabel: 'Model',
    apiPort: 'Port API',
    testingConn: 'Menguji koneksi...',
    connOk: 'Koneksi berhasil!',
    connFail: 'Koneksi gagal',
    configSaved: 'Konfigurasi tersimpan',
    setupDone: 'Pengaturan selesai!',
    nextSteps: 'Langkah selanjutnya:',
    tipOllamaPull: "Tips: jalankan 'ollama pull {model}' jika belum.",
    setupAgain: 'jalankan lclaw setup untuk mengonfigurasi ulang',
    historyTitle: 'Konfigurasi sebelumnya',
    historySkip: 'Mulai baru (konfigurasi baru)',
    historyDeleted: 'Konfigurasi dihapus.',
    historyEmpty: 'Riwayat konfigurasi tidak ditemukan.',
    startOllama: 'Jalankan Ollama: ollama serve',
    pullModel: 'Unduh model: ollama pull {model}',

    // CLI commands
    requireSetup: 'LightClaw belum dikonfigurasi.',
    requireSetupHint: 'Jalankan lclaw setup untuk memulai.',
    chatMode: 'Mode chat — ketik "exit" atau Ctrl+C untuk keluar.',
    goodbye: 'Sampai jumpa! 👋',
    taskLabel: 'Tugas',
    sessionLabel: 'Sesi',
    providerLabel: 'Provider',
    modelLabelShort: 'Model',
    startingServer: 'Memulai server API di port',
    apiReady: 'API siap',
    taskCompleted: 'Tugas selesai.',
    taskFailed: 'Tugas gagal.',
  },
} as const satisfies Record<Lang, Record<string, string>>;

export type TranslationKey = keyof (typeof TRANSLATIONS)['en'];
export type Translations = (typeof TRANSLATIONS)[Lang];

// ─── Active lang state ────────────────────────────────────────────────────────

let activeLang: Lang = 'en';

export function setLang(lang: Lang): void {
  activeLang = lang;
}

export function getLang(): Lang {
  return activeLang;
}

/** Get translation string, with optional {placeholder} interpolation */
export function t(key: TranslationKey, vars?: Record<string, string>): string {
  let str: string = TRANSLATIONS[activeLang][key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, v);
    }
  }
  return str;
}
