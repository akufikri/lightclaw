/**
 * LightClaw — Daemon scheduler
 * Loads all enabled agents, schedules them with node-cron,
 * runs tasks via the orchestrator, and persists results.
 */
import { schedule, type ScheduledTask } from 'node-cron';
import { mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { runTask } from './orchestrator.js';
import { listAgents, updateAgent } from './agentStore.js';
import { CONFIG_DIR } from './config.js';
import type { ScheduledAgent } from '../types/index.js';

// ─── Template variables ───────────────────────────────────────────────────────

function renderTask(template: string): string {
  const now  = new Date();
  const pad  = (n: number) => String(n).padStart(2, '0');
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return template
    .replace(/\{date\}/g,  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`)
    .replace(/\{time\}/g,  `${pad(now.getHours())}:${pad(now.getMinutes())}`)
    .replace(/\{day\}/g,   days[now.getDay()] ?? 'Senin')
    .replace(/\{month\}/g, `${pad(now.getMonth() + 1)}`)
    .replace(/\{year\}/g,  `${now.getFullYear()}`);
}

// ─── Output handlers ──────────────────────────────────────────────────────────

async function handleOutput(agent: ScheduledAgent, result: string): Promise<void> {
  switch (agent.output) {
    case 'file': {
      const dir  = agent.outputPath ?? join(CONFIG_DIR, 'agent-outputs', agent.name);
      mkdirSync(dir, { recursive: true });
      const date = new Date().toISOString().slice(0, 10);
      const file = join(dir, `${date}-${agent.name}.txt`);
      appendFileSync(file, `=== ${new Date().toISOString()} ===\n${result}\n\n`);
      daemonLog(`[${agent.name}] saved → ${file}`);
      break;
    }
    case 'webhook': {
      if (!agent.webhookUrl) {
        daemonLog(`[${agent.name}] webhook_url not set, skipping`);
        return;
      }
      await fetch(agent.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent: agent.name, result, timestamp: new Date().toISOString() }),
      }).catch((e) => daemonLog(`[${agent.name}] webhook error: ${String(e)}`));
      daemonLog(`[${agent.name}] webhook sent → ${agent.webhookUrl}`);
      break;
    }
    case 'stdout':
    default:
      daemonLog(`[${agent.name}] result:\n${result}`);
  }
}

// ─── Run a single agent now ───────────────────────────────────────────────────

export async function runAgentNow(agent: ScheduledAgent): Promise<void> {
  const task = renderTask(agent.task);
  daemonLog(`[${agent.name}] running: ${task.slice(0, 80)}…`);

  const started = Date.now();
  let status: 'success' | 'failed' = 'failed';
  let resultText = '';

  try {
    const response = await runTask({ task });
    status     = response.status === 'success' ? 'success' : 'failed';
    resultText = response.reason ?? '';
    daemonLog(`[${agent.name}] done (${Date.now() - started}ms) status=${status}`);
    await handleOutput(agent, resultText);
  } catch (e) {
    resultText = e instanceof Error ? e.message : String(e);
    daemonLog(`[${agent.name}] error: ${resultText}`);
  }

  updateAgent(agent.id, {
    lastRunAt:  new Date().toISOString(),
    lastStatus: status,
    lastResult: resultText.slice(0, 1000),
  });
}

// ─── Daemon ───────────────────────────────────────────────────────────────────

const _jobs = new Map<string, ScheduledTask>();

export function daemonLog(msg: string): void {
  const ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
  process.stdout.write(`  \x1b[90m${ts}\x1b[0m  ${msg}\n`);
}

export function startDaemon(): void {
  const agents = listAgents().filter((a) => a.enabled);

  if (agents.length === 0) {
    daemonLog('No enabled agents found. Use  lclaw agent create  to add one.');
    return;
  }

  daemonLog(`Starting daemon with ${agents.length} agent(s)…`);

  for (const agent of agents) {
    if (_jobs.has(agent.id)) continue;
    try {
      const job = schedule(agent.schedule, () => {
        void runAgentNow(agent);
      });
      _jobs.set(agent.id, job);
      daemonLog(`[${agent.name}] scheduled  ${agent.schedule}`);
    } catch {
      daemonLog(`[${agent.name}] invalid cron "${agent.schedule}" — skipped`);
    }
  }

  daemonLog('Daemon running. Press Ctrl+C to stop.');
}

export function stopDaemon(): void {
  for (const [id, job] of _jobs) {
    job.stop();
    _jobs.delete(id);
  }
  daemonLog('Daemon stopped.');
}

export function daemonStatus(): { name: string; schedule: string; lastRunAt?: string; lastStatus?: string }[] {
  return listAgents().map((a) => ({
    name:       a.name,
    schedule:   a.schedule,
    enabled:    a.enabled,
    ...(a.lastRunAt  ? { lastRunAt:  a.lastRunAt }  : {}),
    ...(a.lastStatus ? { lastStatus: a.lastStatus } : {}),
  }));
}
