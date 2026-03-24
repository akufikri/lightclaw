#!/usr/bin/env node
import 'dotenv/config';
import { createInterface, emitKeypressEvents } from 'node:readline';
import { Command } from 'commander';
import { runTask } from '../core/orchestrator.js';
import { createSession, resumeSession } from '../core/session.js';
import { loadConfig, applyConfig, configExists } from '../core/config.js';
import { t } from '../core/i18n.js';
import { runSetupWizard } from './setup.js';
import { runPersonaWizard } from './persona.js';
import type { EventHandler, TaskResponse } from '../types/index.js';
import {
  printBanner,
  printPhaseStart,
  printPhaseDone,
  printStepStart,
  printStepDone,
  printResult,
  printError,
  printInfo,
  printSessionId,
  printChatPrompt,
  printShortcuts,
  startSpinner,
  stopSpinner,
  col,
  promptSelect,
  type SelectItem,
} from './terminal.js';

// ─── Suppress JSON logs in CLI / interactive mode ─────────────────────────────
// The API server (src/index.ts) does NOT set this, keeping full JSON stdout.

process.env['LCLAW_SILENT'] = '1';

// ─── Load config from ~/.lightclaw/config.json ────────────────────────────────

const savedConfig = loadConfig();
if (savedConfig) applyConfig(savedConfig);

// ─── Guard: require setup before any task command ─────────────────────────────

function requireConfig(): void {
  if (!configExists()) {
    console.log(`\n  \x1b[33m!\x1b[0m  ${t('requireSetup')}`);
    console.log(`  \x1b[96m\x1b[1mlclaw setup\x1b[0m  ←  ${t('requireSetupHint')}\n`);
    process.exit(1);
  }
}

// ─── Event handler (terminal visualization) ───────────────────────────────────

function makeEventHandler(): EventHandler {
  return (event) => {
    switch (event.type) {
      case 'phase_start':
        if (event.phase) printPhaseStart(event.phase);
        break;
      case 'phase_done':
        if (event.phase) {
          const detail =
            event.phase === 'planning' && event.meta?.['stepCount'] !== undefined
              ? `${event.meta['stepCount']} steps`
              : undefined;
          printPhaseDone(event.phase, event.status ?? 'success', detail);
        }
        break;
      case 'step_start':
        if (event.step) printStepStart(event.step.action, event.step.index, event.step.total);
        break;
      case 'step_done':
        if (event.step) {
          printStepDone(
            event.step.action,
            event.step.index,
            event.step.total,
            event.status ?? 'success',
            event.error,
          );
        }
        break;
    }
  };
}

function displayResult(result: TaskResponse): void {
  const status = result.status === 'success' ? 'success' : 'failed';
  printResult(
    result.reason ?? t(result.status === 'success' ? 'taskCompleted' : 'taskFailed'),
    status,
  );
}

// ─── Interactive home menu ────────────────────────────────────────────────────

async function showHomeMenu(): Promise<void> {
  // Pre-import modules once (dynamic imports are cached after first call)
  const { listChatSessions }                             = await import('../core/db.js');
  const { anyBotRunning }                                = await import('../core/telegramDaemon.js');
  const { schedulerDaemonStatus, startSchedulerDaemon } = await import('../core/schedulerDaemon.js');
  const { listAgents }                                   = await import('./agent.js');
  const { listBotAgents }                                = await import('../core/botAgentStore.js');

  // ── main loop — rebuilt on every iteration so badges are always fresh ──────
  while (true) {
    // ── Reload dynamic state ────────────────────────────────────────────────
    let recentSessions: { id: string; lastActiveAt: string; turns: number }[] = [];
    try {
      recentSessions = listChatSessions(3).map((s) => {
        let turns = 0;
        try { turns = (JSON.parse(s.turns) as unknown[]).length; } catch { /* ignore */ }
        return { id: s.id, lastActiveAt: s.lastActiveAt.slice(0, 16).replace('T', ' '), turns };
      });
    } catch { /* ignore */ }

    // ── Check live daemon / telegram status ─────────────────────────────────
    let tgBadge     = '\x1b[90mOFF\x1b[0m';
    let daemonBadge = '\x1b[90mOFF\x1b[0m';
    try {
      const schedStatus = schedulerDaemonStatus();
      const botAgents   = listBotAgents();
      const tgRunning   = anyBotRunning(botAgents.map((a) => a.id));

      tgBadge     = tgRunning        ? '\x1b[92mON \x1b[0m' : '\x1b[90mOFF\x1b[0m';
      daemonBadge = schedStatus === 'running' ? '\x1b[92mON \x1b[0m' : '\x1b[90mOFF\x1b[0m';

      // Auto-restart scheduler if there are enabled agents but daemon is stopped
      if (schedStatus === 'stopped') {
        try {
          const agents = listAgents().filter((a: { enabled: boolean }) => a.enabled);
          if (agents.length > 0) startSchedulerDaemon();
        } catch { /* no agents yet */ }
      }
    } catch { /* ignore */ }

    // ── Build menu (fresh every iteration) ──────────────────────────────────
    const items: SelectItem[] = [];
    const actions: string[]   = [];

    const addSep  = (label: string) => { items.push({ type: 'sep', label }); };
    const addItem = (icon: string, label: string, sub: string, action: string) => {
      items.push({ type: 'item', icon, label, sub });
      actions.push(action);
    };

    // ── Chat ────────────────────────────────────────────────────────────────
    addSep('Chat');
    addItem('💬', 'Chat baru', 'Mulai percakapan baru', 'chat');
    for (const s of recentSessions) {
      addItem('↩ ', `${s.id.slice(0, 8)}…`, `${s.lastActiveAt}  ·  ${s.turns} turns`, `resume:${s.id}`);
    }

    // ── Agen & Daemon ────────────────────────────────────────────────────────
    addSep('Agen & Daemon');
    addItem('🤖', 'Buat agent',  'Jadwalkan tugas otomatis',    'agent:create');
    addItem('📋', 'Semua agent', 'Kelola scheduled agents',     'agent:list');
    addItem(daemonBadge, 'Daemon', 'Start / stop background daemon', 'daemon:manage');

    // ── Integrasi ────────────────────────────────────────────────────────────
    addSep('Integrasi');
    addItem(tgBadge, 'Telegram', 'Kelola AI agent bot', 'telegram');

    // ── Pengaturan ───────────────────────────────────────────────────────────
    addSep('Pengaturan');
    addItem('⚙️ ', 'Setup LLM',  'Provider & model AI',              'setup');
    addItem('🎭', 'Persona',    'Nama, gaya bicara & browser AI',   'persona');
    addItem('🧩', 'Skills',     'Kapabilitas & pengetahuan kustom', 'skills');
    addItem('🌐', 'Bahasa',     'Indonesia / English',              'language');

    // ── Riwayat ──────────────────────────────────────────────────────────────
    addSep('Riwayat');
    addItem('🕐', 'Sesi chat', 'Semua percakapan tersimpan', 'sessions');
    addItem('📜', 'Log setup', 'Riwayat konfigurasi',        'history');

    addSep('');
    addItem('✕ ', 'Keluar', '', 'exit');

    // ── Reprint banner before each menu render ───────────────────────────────
    printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });

    const selectedItemIdx = await promptSelect(items);

    // ESC on home menu → loop (redisplay menu)
    if (selectedItemIdx === null) { console.log(''); continue; }

    // Map item index → action
    let actionIdx = 0;
    let action = 'exit';
    for (let i = 0; i <= selectedItemIdx; i++) {
      if (items[i]?.type === 'item') {
        if (i === selectedItemIdx) { action = actions[actionIdx] ?? 'exit'; }
        actionIdx++;
      }
    }

    if (action === 'exit') {
      console.log(`\n  Sampai jumpa!\n`);
      process.exit(0);
    }

    console.log('');

    if (action === 'chat') {
      if (!configExists()) { printInfo(`Jalankan  lclaw setup  terlebih dahulu.`); }
      else { await startChatLoop(createSession()); }
    } else if (action.startsWith('resume:')) {
      if (configExists()) { const id = action.slice(7); resumeSession(id); await startChatLoop(id, true); }
    } else if (action === 'agent:create') {
      if (!configExists()) { printInfo(`Jalankan  lclaw setup  terlebih dahulu.`); }
      else { const { runAgentCreateWizard } = await import('./agent.js'); await runAgentCreateWizard(); }
    } else if (action === 'agent:list') {
      const { printAgentList } = await import('./agent.js'); printAgentList();
      await new Promise((r) => setTimeout(r, 1200));
    } else if (action === 'daemon:manage') {
      const { schedulerDaemonStatus, startSchedulerDaemon, stopSchedulerDaemon } = await import('../core/schedulerDaemon.js');
      const { daemonStatus } = await import('../core/scheduler.js');
      const curStatus = schedulerDaemonStatus();
      const G2 = '\x1b[92m'; const DM2 = '\x1b[90m'; const RS2 = '\x1b[0m';
      const dmItems: SelectItem[] = [
        { type: 'item', icon: curStatus === 'running' ? `${G2}ON ${RS2}` : `${DM2}OFF${RS2}`, label: curStatus === 'running' ? 'Stop daemon' : 'Start daemon', sub: '' },
        { type: 'item', icon: 'ℹ ', label: 'Status agent', sub: '' },
        { type: 'item', icon: '← ', label: 'Kembali', sub: '' },
      ];
      const dmIdx = await promptSelect(dmItems);
      if (dmIdx === 0) {
        if (curStatus === 'running') {
          const r = stopSchedulerDaemon();
          printInfo(r.stopped ? `Daemon dihentikan (PID ${r.pid})` : 'Daemon tidak berjalan.');
        } else {
          const r = startSchedulerDaemon();
          if (r.started)       printInfo(`Daemon berjalan di background (PID ${r.pid})`);
          else if (r.already)  printInfo(`Daemon sudah berjalan (PID ${r.pid})`);
          else                 printInfo('Gagal start daemon — pastikan ada agent aktif.');
        }
        await new Promise((r) => setTimeout(r, 1200));
      } else if (dmIdx === 1) {
        const rows = daemonStatus();
        if (!rows.length) printInfo('Belum ada agent. Buat dengan:  lclaw agent create');
        else rows.forEach((r) => printInfo(`${r.name}  ${r.schedule}  ${r.lastStatus ?? '—'}`));
        await new Promise((r) => setTimeout(r, 1500));
      }
    } else if (action === 'setup') {
      await runSetupWizard(configExists());
    } else if (action === 'persona') {
      await runPersonaWizard();
    } else if (action === 'skills') {
      const { runSkillsWizard } = await import('./skills.js');
      await runSkillsWizard();
    } else if (action === 'telegram') {
      const { runTelegramMenu } = await import('./telegram.js');
      await runTelegramMenu();
    } else if (action === 'language') {
      await showLanguageMenu();
    } else if (action === 'sessions') {
      const { listChatSessions } = await import('../core/db.js');
      const rows2 = listChatSessions(20);
      if (!rows2.length) { printInfo('Belum ada sesi tersimpan.'); }
      else {
        rows2.forEach((s) => {
          let turns = 0;
          try { turns = (JSON.parse(s.turns) as unknown[]).length; } catch { /* ignore */ }
          printInfo(`${s.id.slice(0, 8)}…  ${s.lastActiveAt.slice(0, 16).replace('T', ' ')}  ${turns} turns`);
        });
      }
      await new Promise((r) => setTimeout(r, 1500));
    } else if (action === 'history') {
      program.parse(['node', 'lclaw', 'history']);
    }
    // Loop continues → banner + fresh badges redrawn at top of next iteration
  }
}

// ─── Program ──────────────────────────────────────────────────────────────────

const program = new Command();

program
  .name('lclaw')
  .description('🐾 Lightweight AI Agent — fast, secure, local-first')
  .version('0.1.0')
  .action(async () => {
    await showHomeMenu();
  });

// ── lightclaw setup ────────────────────────────────────────────────────────────

program
  .command('setup')
  .alias('configure')
  .description('Interactive setup wizard — configure AI provider and model')
  .action(async () => {
    await runSetupWizard(configExists());
  });

// ── lclaw persona ──────────────────────────────────────────────────────────────

program
  .command('persona')
  .description('Personalize AI behaviour — tone, content filter, auto-browser, and more')
  .action(async () => {
    await runPersonaWizard();
  });

// ── lightclaw start ────────────────────────────────────────────────────────────

program
  .command('start')
  .description('Start the LightClaw API server (POST /run, GET /health)')
  .option('-p, --port <number>', 'Port to listen on (overrides config)')
  .action(async (opts: { port?: string }) => {
    requireConfig();

    if (opts.port) process.env['PORT'] = opts.port;
    const port = parseInt(process.env['PORT'] ?? '3000', 10);

    printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });
    printInfo(`${t('startingServer')} ${port}...`);
    console.log('');

    const { serve } = await import('@hono/node-server');
    const { app } = await import('../api/server.js');
    const { createLogger } = await import('../core/logger.js');

    const logger = createLogger('server_start');
    serve({ fetch: app.fetch, port }, () => {
      logger.info('LightClaw API server started', { port });
      printInfo(`${t('apiReady')} → http://localhost:${port}`);
      printInfo('POST /run    { "task": "..." }');
      printInfo('GET  /health');
      console.log('');
    });
  });

// ── lightclaw run "<task>" ─────────────────────────────────────────────────────

program
  .command('run <task>')
  .description('Run a single task and print the result')
  .option('-s, --session <id>', 'Resume an existing session by ID')
  .action(async (task: string, opts: { session?: string }) => {
    requireConfig();
    printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });
    printInfo(`${t('taskLabel')}: ${task}`);
    if (opts.session) printInfo(`${t('sessionLabel')}: ${opts.session}`);
    console.log('');

    const result = await runTask(
      { task, ...(opts.session !== undefined ? { sessionId: opts.session } : {}) },
      makeEventHandler(),
    );

    displayResult(result);
    if (result.status !== 'success') process.exit(1);
  });

// ── Shared chat loop ──────────────────────────────────────────────────────────

async function startChatLoop(sessionId: string, isResume = false): Promise<void> {
  printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });
  printInfo(t('chatMode'));
  printSessionId(sessionId);
  if (isResume) printInfo(col('bCyan', '↩  Session dilanjutkan'));
  printShortcuts();

  return new Promise<void>((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });

    emitKeypressEvents(process.stdin, rl);
    if (process.stdin.isTTY) process.stdin.setRawMode(true);

    let _abortCtrl: AbortController | null = null;
    let _busy = false;

    type KeyInfo = { ctrl?: boolean; name?: string };
    process.stdin.on('keypress', (_ch: unknown, key: KeyInfo | undefined) => {
      if (!key) return;
      if (key.name === 'escape' && _abortCtrl) {
        _abortCtrl.abort();
        _abortCtrl = null;
        stopSpinner();
        console.log(`\n  ${col('gray', '⊘  Dibatalkan')}\n`);
        printChatPrompt();
        return;
      }
      if (key.ctrl && key.name === 'l') {
        process.stdout.write('\x1b[2J\x1b[H');
        printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });
        printInfo(t('chatMode'));
        printChatPrompt();
      }
    });

    const exitChat = () => {
      stopSpinner();
      rl.removeAllListeners();
      rl.close();
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdin.removeAllListeners('keypress');
      resolve();
    };

    const prompt = (): void => { printChatPrompt(); };

    rl.on('line', async (input: string) => {
      const trimmed = input.trim();
      if (!trimmed) { prompt(); return; }
      if (trimmed === 'exit' || trimmed === 'quit') {
        console.log(`\n  ${t('goodbye')}\n`);
        exitChat();
        return;
      }

      if (_busy) return;
      _busy = true;

      console.log('');
      _abortCtrl = new AbortController();
      startSpinner(col('gray', 'thinking…  ') + '\x1b[2m\x1b[90m(ESC to cancel)\x1b[0m', 'validating');
      try {
        const result = await runTask({ task: trimmed, sessionId }, undefined, _abortCtrl.signal);
        stopSpinner();
        displayResult(result);
      } catch (err) {
        stopSpinner();
        if ((err as { name?: string }).name !== 'AbortError') {
          displayResult({ taskId: '', status: 'failed', reason: err instanceof Error ? err.message : String(err), correlationId: '' });
        }
      } finally {
        _abortCtrl = null;
        _busy = false;
        import('../tools/browserSession.js').then((m) => m.closeBrowserSession()).catch(() => {});
      }
      prompt();
    });

    rl.on('close', exitChat);
    prompt();
  });
}

// ── lightclaw chat ─────────────────────────────────────────────────────────────

program
  .command('chat')
  .description('Interactive multi-turn chat mode with session memory')
  .action(async () => {
    requireConfig();
    await startChatLoop(createSession());
  });

// ── lclaw continue <session-id> ───────────────────────────────────────────────

program
  .command('continue <sessionId>')
  .description('Resume a previous chat session by its ID (or first 8 chars)')
  .action(async (inputId: string) => {
    requireConfig();

    // Support partial ID (first 8 chars shown in banner)
    const { listChatSessions } = await import('../core/db.js');
    const all = listChatSessions(100);
    const match = all.find((s) => s.id === inputId || s.id.startsWith(inputId));

    if (!match) {
      printError(`Session tidak ditemukan: ${inputId}`);
      printInfo('Gunakan  lclaw sessions  untuk melihat sesi yang tersimpan.');
      process.exit(1);
    }

    const session = resumeSession(match.id);
    if (!session) {
      printError('Gagal memuat sesi dari database.');
      process.exit(1);
    }

    await startChatLoop(match.id, true);
  });

// ── lclaw sessions ────────────────────────────────────────────────────────────

program
  .command('sessions')
  .description('List all saved chat sessions')
  .action(async () => {
    const { listChatSessions } = await import('../core/db.js');
    printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });

    const rows = listChatSessions(50);
    if (rows.length === 0) {
      printInfo('Belum ada sesi tersimpan.');
      return;
    }

    const CYAN = '\x1b[96m';
    const GRAY = '\x1b[90m';
    const BOLD = '\x1b[1m';
    const R    = '\x1b[0m';

    console.log(`  ${BOLD}Session ID        Last Active          Turns${R}`);
    console.log(`  ${GRAY}${'─'.repeat(52)}${R}`);

    for (const row of rows) {
      let turns = 0;
      try { turns = (JSON.parse(row.turns) as unknown[]).length; } catch { /* ignore */ }
      const shortId   = row.id.slice(0, 8);
      const lastActive = row.lastActiveAt.slice(0, 16).replace('T', ' ');
      console.log(`  ${CYAN}${shortId}${R}  ${GRAY}${lastActive}${R}   ${String(turns).padStart(3)} turns`);
    }

    console.log(`\n  ${GRAY}To resume:  lclaw continue <session-id>${R}\n`);
  });

// ── Language menu (shared — used by command AND home menu) ────────────────────

async function showLanguageMenu(): Promise<void> {
  const { loadConfig: lc, saveConfig: sc, configExists: ce } = await import('../core/config.js');
  const { setLang } = await import('../core/i18n.js');

  const cfg     = lc();
  const current = cfg?.language ?? 'en';

  const GRN = '\x1b[92m';
  const BLD = '\x1b[1m';
  const RS2 = '\x1b[0m';

  const check = (lang: string) => current === lang ? `${GRN}●${RS2}` : ' ';

  console.log('');
  console.log(`  ${BLD}Pilih Bahasa / Choose Language${RS2}`);
  console.log(`  \x1b[90m${'─'.repeat(32)}\x1b[0m`);

  const menuItems: SelectItem[] = [
    { type: 'item', icon: check('id'), label: 'Bahasa Indonesia', value: 'id' },
    { type: 'item', icon: check('en'), label: 'English',          value: 'en' },
  ];

  const idx = await promptSelect(menuItems);
  if (idx === null) return; // ESC → caller (home menu loop) handles redirect

  const lang = (menuItems[idx] as { value?: string })?.value ?? null;
  if (!lang || lang === current) {
    console.log(`\n  \x1b[90mTidak ada perubahan.\x1b[0m\n`);
  } else if (!ce() || !cfg) {
    console.log(`\n  \x1b[90mJalankan  lclaw setup  terlebih dahulu.\x1b[0m\n`);
  } else {
    sc({ ...cfg, language: lang as 'id' | 'en' });
    setLang(lang as 'id' | 'en');
    const label = lang === 'id' ? 'Bahasa Indonesia' : 'English';
    console.log(`\n  ${GRN}✓${RS2}  Bahasa diubah ke ${BLD}${label}${RS2}\n`);
  }
  await new Promise((r) => setTimeout(r, 700));
}

// ── lclaw language ────────────────────────────────────────────────────────────

program
  .command('language')
  .alias('lang')
  .description('Switch UI language (Indonesia / English)')
  .action(async () => { await showLanguageMenu(); });

// ── lclaw history ──────────────────────────────────────────────────────────────

program
  .command('history')
  .description('List all saved setup configs from the SQLite history')
  .option('-d, --delete <id>', 'Delete a history entry by ID')
  .action(async (opts: { delete?: string }) => {
    const { getSetupHistory, deleteSetupById } = await import('../core/db.js');

    if (opts.delete) {
      const id = parseInt(opts.delete, 10);
      deleteSetupById(id);
      printInfo(t('historyDeleted'));
      return;
    }

    printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });
    const rows = getSetupHistory(50);

    if (rows.length === 0) {
      printInfo(t('historyEmpty'));
      return;
    }

    const CYAN  = '\x1b[96m';
    const GRAY  = '\x1b[90m';
    const BOLD  = '\x1b[1m';
    const R     = '\x1b[0m';

    console.log(`  ${BOLD}ID   Date/Time          Provider   Model                        Base URL${R}`);
    console.log(`  ${GRAY}${'─'.repeat(80)}${R}`);

    for (const rec of rows) {
      const date    = rec.createdAt.slice(0, 16).replace('T', ' ');
      const idStr   = String(rec.id).padEnd(4);
      const prov    = rec.provider.padEnd(10);
      const model   = rec.model.padEnd(28);
      const url     = rec.baseUrl ? `${GRAY}${rec.baseUrl}${R}` : `${GRAY}—${R}`;
      console.log(`  ${CYAN}${idStr}${R} ${GRAY}${date}${R}  ${prov} ${model} ${url}`);
    }

    console.log(`\n  ${GRAY}To delete:  lclaw history --delete <id>${R}\n`);
  });

// ── lclaw skills ──────────────────────────────────────────────────────────────

program
  .command('skills')
  .description('Manage AI skills — toggle built-ins, add custom from .md / .pdf')
  .action(async () => {
    const { runSkillsWizard } = await import('./skills.js');
    await runSkillsWizard();
  });

// ── lclaw telegram ────────────────────────────────────────────────────────────

const telegramCmd = program
  .command('telegram')
  .description('Manage Telegram bot integration (setup, start)');

telegramCmd
  .command('setup')
  .description('Configure Telegram bot token interactively')
  .action(async () => {
    const { runTelegramSetupWizard } = await import('./telegram.js');
    await runTelegramSetupWizard();
  });

telegramCmd
  .command('start')
  .description('Start a Telegram bot for an agent')
  .option('--agent <id>', 'Agent ID to start the bot for')
  .action(async (opts: { agent?: string }) => {
    requireConfig();
    if (!opts.agent) {
      printError('Gunakan: lclaw telegram start --agent <agentId>');
      process.exit(1);
    }
    const { runTelegramStart } = await import('./telegram.js');
    await runTelegramStart(opts.agent);
  });

telegramCmd
  .command('stop')
  .description('Stop the background Telegram bot')
  .action(async () => {
    const { runTelegramStop } = await import('./telegram.js');
    runTelegramStop();
  });

telegramCmd
  .command('status')
  .description('Show Telegram bot status')
  .action(async () => {
    const { runTelegramStatus } = await import('./telegram.js');
    runTelegramStatus();
  });

telegramCmd
  .command('log')
  .description('Show last N lines of telegram.log (default 50)')
  .option('-n, --lines <number>', 'Number of lines to show', '50')
  .action(async (opts: { lines?: string }) => {
    const { runTelegramLog } = await import('./telegram.js');
    runTelegramLog(parseInt(opts.lines ?? '50', 10));
  });

// ── lclaw agent ───────────────────────────────────────────────────────────────

const agentCmd = program
  .command('agent')
  .description('Manage scheduled agents (create, list, run, toggle, delete)');

agentCmd
  .command('create')
  .description('Create a new scheduled agent with a wizard')
  .action(async () => {
    requireConfig();
    const { runAgentCreateWizard } = await import('./agent.js');
    await runAgentCreateWizard();
  });

agentCmd
  .command('list')
  .alias('ls')
  .description('List all scheduled agents')
  .action(async () => {
    const { printAgentList } = await import('./agent.js');
    printAgentList();
  });

agentCmd
  .command('run <name>')
  .description('Run a scheduled agent once immediately')
  .action(async (name: string) => {
    requireConfig();
    const { runAgentOnce } = await import('./agent.js');
    await runAgentOnce(name);
  });

agentCmd
  .command('toggle <name>')
  .description('Enable or disable a scheduled agent')
  .action(async (name: string) => {
    const { toggleAgentCmd } = await import('./agent.js');
    toggleAgentCmd(name);
  });

agentCmd
  .command('delete <name>')
  .alias('rm')
  .description('Delete a scheduled agent')
  .action(async (name: string) => {
    const { deleteAgentCmd } = await import('./agent.js');
    await deleteAgentCmd(name);
  });

// ── lclaw daemon ──────────────────────────────────────────────────────────────

const daemonCmd = program
  .command('daemon')
  .description('Control the LightClaw background daemon (runs all enabled agents on schedule)');

daemonCmd
  .command('start')
  .description('Start the daemon (keep running 24/7 via PM2 or systemd)')
  .action(async () => {
    requireConfig();
    printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });

    const { startDaemon } = await import('../core/scheduler.js');
    startDaemon();

    // Keep the process alive
    process.on('SIGINT',  () => { import('../core/scheduler.js').then((m) => m.stopDaemon()); process.exit(0); });
    process.on('SIGTERM', () => { import('../core/scheduler.js').then((m) => m.stopDaemon()); process.exit(0); });
    await new Promise<void>(() => { /* run forever */ });
  });

daemonCmd
  .command('status')
  .description('Show status of all scheduled agents')
  .action(async () => {
    const { daemonStatus } = await import('../core/scheduler.js');
    const rows = daemonStatus();

    if (rows.length === 0) {
      printInfo('Belum ada agent. Buat dengan:  lclaw agent create');
      return;
    }

    const CYAN = '\x1b[96m';
    const GRAY = '\x1b[90m';
    const BOLD = '\x1b[1m';
    const GRN  = '\x1b[92m';
    const RED  = '\x1b[91m';
    const R2   = '\x1b[0m';

    console.log('');
    console.log(`  ${BOLD}${'Agent'.padEnd(18)} ${'Schedule'.padEnd(16)} Status        Last Run${R2}`);
    console.log(`  ${GRAY}${'─'.repeat(62)}${R2}`);

    for (const row of rows) {
      const enabled = (row as { enabled?: boolean }).enabled;
      const dot     = enabled ? `${GRN}●${R2}` : `${GRAY}○${R2}`;
      const status  = row.lastStatus === 'success' ? `${GRN}✓ ok${R2}    ` : row.lastStatus === 'failed' ? `${RED}✗ fail${R2}  ` : `${GRAY}—${R2}       `;
      const last    = row.lastRunAt ? row.lastRunAt.slice(0, 16).replace('T', ' ') : `${GRAY}never${R2}`;
      console.log(`  ${dot} ${CYAN}${row.name.padEnd(17)}${R2} ${GRAY}${row.schedule.padEnd(15)}${R2} ${status} ${last}`);
    }
    console.log('');
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  stopSpinner();
  const msg = err instanceof Error ? err.message : String(err);
  printError(msg);
  process.exit(1);
});
