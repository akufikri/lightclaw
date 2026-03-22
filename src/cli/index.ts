#!/usr/bin/env node
import 'dotenv/config';
import { createInterface, emitKeypressEvents } from 'node:readline';
import { Command } from 'commander';
import { runTask } from '../core/orchestrator.js';
import { createSession } from '../core/session.js';
import { loadConfig, applyConfig, configExists } from '../core/config.js';
import { t } from '../core/i18n.js';
import { runSetupWizard } from './setup.js';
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
  stopSpinner,
} from './terminal.js';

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

// ─── Program ──────────────────────────────────────────────────────────────────

const program = new Command();

program
  .name('lclaw')
  .description('🐾 Lightweight AI Agent — fast, secure, local-first')
  .version('0.1.0');

// ── lightclaw setup ────────────────────────────────────────────────────────────

program
  .command('setup')
  .alias('configure')
  .description('Interactive setup wizard — configure AI provider and model')
  .action(async () => {
    await runSetupWizard(configExists());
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

// ── lightclaw chat ─────────────────────────────────────────────────────────────

program
  .command('chat')
  .description('Interactive multi-turn chat mode with session memory')
  .action(async () => {
    requireConfig();
    printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });
    const sessionId = createSession();
    printInfo(t('chatMode'));
    printSessionId(sessionId);
    printShortcuts();

    const rl = createInterface({ input: process.stdin, output: process.stdout });

    // ── Keyboard shortcuts ───────────────────────────────────────────────────
    emitKeypressEvents(process.stdin, rl);
    if (process.stdin.isTTY) process.stdin.setRawMode(true);

    type KeyInfo = { ctrl?: boolean; name?: string };
    process.stdin.on('keypress', (_ch: unknown, key: KeyInfo | undefined) => {
      if (!key) return;
      if (key.ctrl && key.name === 'l') {
        // Ctrl+L — clear screen and redraw
        process.stdout.write('\x1b[2J\x1b[H');
        printBanner({ provider: savedConfig?.llm.provider, model: savedConfig?.llm.model });
        printInfo(t('chatMode'));
        printChatPrompt();
      }
    });

    const prompt = (): void => {
      printChatPrompt();
    };

    rl.on('line', async (input: string) => {
      const trimmed = input.trim();
      if (!trimmed || trimmed === 'exit' || trimmed === 'quit') {
        stopSpinner();
        console.log(`\n  ${t('goodbye')}\n`);
        rl.close();
        process.exit(0);
      }

      rl.pause();
      console.log('');
      const result = await runTask({ task: trimmed, sessionId }, makeEventHandler());
      displayResult(result);
      rl.resume();
      prompt();
    });

    rl.on('close', () => {
      stopSpinner();
      process.exit(0);
    });

    prompt();
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  stopSpinner();
  const msg = err instanceof Error ? err.message : String(err);
  printError(msg);
  process.exit(1);
});
