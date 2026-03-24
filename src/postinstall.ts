#!/usr/bin/env node
/**
 * LightClaw — postinstall hook
 * Runs after `npm install -g lightclaw`.
 * Auto-starts background services that were previously configured.
 */
import { listBotAgents } from './core/botAgentStore.js';
import { agentBotStatus, startAgentBot } from './core/telegramDaemon.js';
import { startSchedulerDaemon, schedulerDaemonStatus } from './core/schedulerDaemon.js';

// ── Telegram bots — one per agent that has a token ────────────────────────────
try {
  const agents = listBotAgents().filter((a) => !!a.telegramToken);
  for (const agent of agents) {
    if (agentBotStatus(agent.id) === 'stopped') {
      const r = startAgentBot(agent.id);
      if (r.started) console.log(`  🐾 Bot "${agent.name}" started (PID ${r.pid})`);
    }
  }
} catch { /* bot agents not yet configured */ }

// ── Scheduler daemon ──────────────────────────────────────────────────────────
if (schedulerDaemonStatus() === 'stopped') {
  try {
    const { listAgents } = await import('./core/agentStore.js');
    const hasEnabled = listAgents().some((a) => a.enabled);
    if (hasEnabled) {
      const r = startSchedulerDaemon();
      if (r.started) console.log(`  ⚡ Scheduler daemon started (PID ${r.pid})`);
    }
  } catch { /* no agents configured yet */ }
}
