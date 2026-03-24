import { createInterface } from 'node:readline';
import {
  createAgent, listAgents, deleteAgent, toggleAgent, getAgentByName,
} from '../core/agentStore.js';

export { listAgents };
import { runAgentNow } from '../core/scheduler.js';
import type { AgentOutput } from '../types/index.js';

// ─── ANSI helpers ─────────────────────────────────────────────────────────────

const C  = '\x1b[96m';   // cyan
const G  = '\x1b[92m';   // green
const R  = '\x1b[91m';   // red
const Y  = '\x1b[93m';   // yellow
const DM = '\x1b[90m';   // dim gray
const B  = '\x1b[1m';    // bold
const RS = '\x1b[0m';    // reset

function ask(rl: ReturnType<typeof createInterface>, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

// ─── CRON presets ─────────────────────────────────────────────────────────────

const CRON_PRESETS: { label: string; value: string }[] = [
  { label: 'Setiap hari jam 08:00',     value: '0 8 * * *'    },
  { label: 'Setiap hari jam 20:00',     value: '0 20 * * *'   },
  { label: 'Setiap jam',                value: '0 * * * *'    },
  { label: 'Setiap 30 menit',           value: '*/30 * * * *' },
  { label: 'Setiap Senin jam 09:00',    value: '0 9 * * 1'    },
  { label: 'Awal bulan jam 08:00',      value: '0 8 1 * *'    },
  { label: 'Custom (masukkan sendiri)', value: '__custom__'    },
];

// ─── Create wizard ────────────────────────────────────────────────────────────

export async function runAgentCreateWizard(): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });

  console.log('');
  console.log(`  ${B}Buat Scheduled Agent Baru${RS}`);
  console.log(`  ${DM}${'─'.repeat(40)}${RS}`);
  console.log('');

  const name = (await ask(rl, `  ${C}Nama agent${RS} (huruf kecil, tanpa spasi): `)).trim().toLowerCase().replace(/\s+/g, '-');
  if (!name) { console.log(`\n  ${R}Nama wajib diisi.${RS}\n`); rl.close(); return; }

  if (getAgentByName(name)) {
    console.log(`\n  ${R}Agent "${name}" sudah ada.${RS}\n`); rl.close(); return;
  }

  const description = (await ask(rl, `  ${C}Deskripsi${RS}: `)).trim();

  const task = (await ask(
    rl,
    `  ${C}Task template${RS} ${DM}(gunakan {date} {day} {time} untuk variabel)${RS}\n  > `,
  )).trim();
  if (!task) { console.log(`\n  ${R}Task wajib diisi.${RS}\n`); rl.close(); return; }

  // Schedule
  console.log('');
  console.log(`  ${B}Pilih jadwal:${RS}`);
  CRON_PRESETS.forEach((p, i) => console.log(`  ${C}${i + 1}${RS}  ${p.label}`));
  console.log('');

  const schedChoice = parseInt((await ask(rl, `  Pilih [1-${CRON_PRESETS.length}]: `)).trim(), 10);
  const preset = CRON_PRESETS[schedChoice - 1];
  let schedule = preset?.value ?? '0 8 * * *';

  if (schedule === '__custom__') {
    schedule = (await ask(rl, `  ${C}Cron expression${RS} (e.g. "0 8 * * *"): `)).trim();
  }

  // Output
  console.log('');
  console.log(`  ${B}Output:${RS}`);
  console.log(`  ${C}1${RS}  stdout  ${DM}(tampilkan di terminal / log)${RS}`);
  console.log(`  ${C}2${RS}  file    ${DM}(simpan ke folder)${RS}`);
  console.log(`  ${C}3${RS}  webhook ${DM}(kirim POST ke URL)${RS}`);
  console.log('');

  const outChoice = (await ask(rl, '  Pilih [1-3]: ')).trim();
  let output: AgentOutput = 'stdout';
  let outputPath: string | undefined;
  let webhookUrl: string | undefined;

  if (outChoice === '2') {
    output     = 'file';
    outputPath = (await ask(rl, `  ${C}Folder output${RS} (default: ~/.lightclaw/agent-outputs/${name}): `)).trim() || undefined;
  } else if (outChoice === '3') {
    output     = 'webhook';
    webhookUrl = (await ask(rl, `  ${C}Webhook URL${RS}: `)).trim();
  }

  rl.close();

  const agent = createAgent({
    name, description, schedule, task, output, enabled: true,
    ...(outputPath  ? { outputPath }  : {}),
    ...(webhookUrl  ? { webhookUrl }  : {}),
  });

  console.log('');
  console.log(`  ${G}✓${RS}  Agent ${B}${agent.name}${RS} berhasil dibuat!`);
  console.log(`  ${DM}Schedule : ${schedule}${RS}`);
  console.log(`  ${DM}Output   : ${output}${RS}`);

  // Auto-start scheduler daemon if not already running
  try {
    const { schedulerDaemonStatus, startSchedulerDaemon } = await import('../core/schedulerDaemon.js');
    if (schedulerDaemonStatus() === 'stopped') {
      const r = startSchedulerDaemon();
      if (r.started) {
        console.log('');
        console.log(`  ${G}⚡${RS}  Daemon otomatis dijalankan di background  ${DM}(PID ${r.pid})${RS}`);
      }
    } else {
      console.log('');
      console.log(`  ${G}⚡${RS}  Daemon sudah berjalan — agent akan aktif sesuai jadwal.`);
    }
  } catch { /* ignore */ }

  console.log('');
  console.log(`  Test sekarang  :  ${C}lclaw agent run ${name}${RS}`);
  console.log('');
}

// ─── List ─────────────────────────────────────────────────────────────────────

export function printAgentList(): void {
  const agents = listAgents();

  console.log('');
  if (agents.length === 0) {
    console.log(`  ${DM}Belum ada agent. Buat dengan:  lclaw agent create${RS}\n`);
    return;
  }

  console.log(`  ${B}${'Nama'.padEnd(18)} ${'Schedule'.padEnd(16)} ${'Output'.padEnd(10)} Status        Last Run${RS}`);
  console.log(`  ${DM}${'─'.repeat(75)}${RS}`);

  for (const a of agents) {
    const enabledBadge = a.enabled ? `${G}●${RS}` : `${DM}○${RS}`;
    const statusBadge  = a.lastStatus === 'success' ? `${G}✓ ok${RS}    ` : a.lastStatus === 'failed' ? `${R}✗ fail${RS}  ` : `${DM}—${RS}       `;
    const lastRun      = a.lastRunAt ? a.lastRunAt.slice(0, 16).replace('T', ' ') : `${DM}never${RS}  `;
    console.log(`  ${enabledBadge} ${a.name.padEnd(17)} ${DM}${a.schedule.padEnd(15)}${RS} ${a.output.padEnd(10)} ${statusBadge} ${lastRun}`);
    if (a.description) console.log(`    ${DM}${a.description}${RS}`);
  }
  console.log('');
  console.log(`  ${DM}lclaw agent run <name>    — jalankan sekali sekarang${RS}`);
  console.log(`  ${DM}lclaw agent toggle <name> — aktif/nonaktif${RS}`);
  console.log(`  ${DM}lclaw agent delete <name> — hapus agent${RS}`);
  console.log('');
}

// ─── Run once ─────────────────────────────────────────────────────────────────

export async function runAgentOnce(name: string): Promise<void> {
  const agent = getAgentByName(name);
  if (!agent) {
    console.error(`\n  ${R}✗${RS}  Agent "${name}" tidak ditemukan.\n`);
    process.exit(1);
  }

  console.log('');
  console.log(`  ${Y}▶${RS}  Menjalankan agent ${B}${agent.name}${RS}…`);
  console.log('');
  await runAgentNow(agent);
}

// ─── Toggle ───────────────────────────────────────────────────────────────────

export function toggleAgentCmd(name: string): void {
  const agent = getAgentByName(name);
  if (!agent) {
    console.error(`\n  ${R}✗${RS}  Agent "${name}" tidak ditemukan.\n`);
    return;
  }
  const next = !agent.enabled;
  toggleAgent(name, next);
  const badge = next ? `${G}aktif${RS}` : `${DM}nonaktif${RS}`;
  console.log(`\n  ${G}✓${RS}  Agent ${B}${name}${RS} sekarang ${badge}.\n`);

  // Auto-start daemon when enabling an agent
  if (next) {
    import('../core/schedulerDaemon.js').then(({ schedulerDaemonStatus, startSchedulerDaemon }) => {
      if (schedulerDaemonStatus() === 'stopped') {
        const r = startSchedulerDaemon();
        if (r.started) console.log(`  ${G}⚡${RS}  Daemon otomatis dijalankan  ${DM}(PID ${r.pid})${RS}\n`);
      }
    }).catch(() => {});
  }
}

// ─── Delete ───────────────────────────────────────────────────────────────────

export async function deleteAgentCmd(name: string): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const confirm = await ask(rl, `  ${R}Hapus agent "${name}"?${RS} [y/N]: `);
  rl.close();

  if (confirm.trim().toLowerCase() !== 'y') {
    console.log(`\n  ${DM}Dibatalkan.${RS}\n`);
    return;
  }

  const ok = deleteAgent(name);
  if (ok) {
    console.log(`\n  ${G}✓${RS}  Agent ${B}${name}${RS} dihapus.\n`);
  } else {
    console.log(`\n  ${R}✗${RS}  Agent "${name}" tidak ditemukan.\n`);
  }
}
