/**
 * LightClaw — Telegram per-agent management
 *
 * Each BotAgent owns its own Telegram bot token.
 * One background process runs per agent.
 */
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import {
  listBotAgents, createBotAgent, updateBotAgent, deleteBotAgent,
  getBotAgentById, type BotAgent,
} from '../core/botAgentStore.js';
import {
  agentBotStatus, startAgentBot, stopAgentBot,
  telegramLogFile,
} from '../core/telegramDaemon.js';
import { promptSelect, type SelectItem } from './terminal.js';

// ─── ANSI ─────────────────────────────────────────────────────────────────────

const C  = '\x1b[96m';
const G  = '\x1b[92m';
const R  = '\x1b[91m';
const Y  = '\x1b[93m';
const DM = '\x1b[90m';
const B  = '\x1b[1m';
const RS = '\x1b[0m';

function ask(rl: ReturnType<typeof createInterface>, q: string): Promise<string> {
  return new Promise((resolve) => rl.question(q, (a) => resolve(a.trim())));
}

const TONE_OPTIONS: BotAgent['tone'][] = ['friendly', 'assertive', 'formal', 'casual', 'expert'];
const TONE_LABELS: Record<BotAgent['tone'], string> = {
  friendly: 'Bersahabat', assertive: 'Tegas', formal: 'Formal', casual: 'Santai', expert: 'Ahli',
};

// ─── Create agent wizard ──────────────────────────────────────────────────────

async function createAgentWizard(rl: ReturnType<typeof createInterface>): Promise<BotAgent | null> {
  console.log(`\n  ${B}Buat AI Agent Baru${RS}`);
  console.log(`  ${DM}${'─'.repeat(38)}${RS}\n`);

  const name = await ask(rl, `  ${C}Nama agent${RS} (contoh: Ariya): `);
  if (!name) { console.log(`\n  ${R}✗${RS}  Nama tidak boleh kosong.\n`); return null; }

  const description = await ask(rl, `  ${C}Deskripsi singkat${RS} ${DM}[Enter untuk skip]${RS}: `);

  console.log(`\n  Pilih gaya bicara:`);
  TONE_OPTIONS.forEach((t, i) =>
    console.log(`  ${C}[${i + 1}]${RS}  ${TONE_LABELS[t]}`),
  );
  const toneRaw = await ask(rl, `  Pilihan ${DM}[1]${RS}: `);
  const toneIdx = toneRaw === '' ? 0 : Math.max(0, parseInt(toneRaw, 10) - 1);
  const tone = TONE_OPTIONS[toneIdx < TONE_OPTIONS.length ? toneIdx : 0] ?? 'friendly';

  const instruction = await ask(rl, `  ${C}Instruksi kustom${RS} ${DM}[Enter untuk skip]${RS}: `);

  const tokenInput = await ask(rl, `\n  ${C}Telegram Bot Token${RS} ${DM}(dari @BotFather, atau Enter untuk skip)${RS}: `);

  // Validate token if provided
  let telegramToken = '';
  if (tokenInput) {
    console.log(`\n  ${Y}⟳${RS}  Memverifikasi token…`);
    try {
      const res  = await fetch(`https://api.telegram.org/bot${tokenInput}/getMe`);
      const data = await res.json() as { ok: boolean; result?: { username: string; first_name: string } };
      if (!data.ok) {
        console.log(`  ${R}✗${RS}  Token tidak valid. Agent dibuat tanpa token Telegram.\n`);
      } else {
        console.log(`  ${G}✓${RS}  Terhubung ke ${B}@${data.result!.username}${RS} (${data.result!.first_name})\n`);
        telegramToken = tokenInput;
      }
    } catch {
      console.log(`  ${R}✗${RS}  Gagal menghubungi Telegram API. Agent dibuat tanpa token.\n`);
    }
  }

  return createBotAgent({ name, description, tone, instruction, telegramToken });
}

// ─── Agent detail submenu ─────────────────────────────────────────────────────

export async function runAgentDetail(agentId: string): Promise<void> {
  const agent = getBotAgentById(agentId);
  if (!agent) { console.log(`\n  ${R}✗${RS}  Agent tidak ditemukan.\n`); return; }

  const status    = agentBotStatus(agentId);
  const isRunning = status === 'running';
  const hasToken  = !!agent.telegramToken;

  const tokenMasked = agent.telegramToken
    ? agent.telegramToken.slice(0, 8) + '…' + agent.telegramToken.slice(-4)
    : `${DM}(belum dikonfigurasi)${RS}`;

  console.log(`\n  ${B}${agent.name}${RS}  ${DM}${agent.description || ''}${RS}`);
  console.log(`  ${DM}Token: ${tokenMasked}${RS}\n`);

  const items: SelectItem[] = [
    { type: 'item', icon: '⚙️ ', label: 'Setup / ganti token', sub: 'Token dari @BotFather' },
    {
      type: 'item',
      icon: isRunning ? `${R}■${RS} ` : `${G}▶${RS} `,
      label: isRunning ? 'Stop bot' : 'Start bot',
      sub: !hasToken ? 'Token belum dikonfigurasi' : '',
    },
    { type: 'item', icon: 'ℹ ', label: 'Status', sub: '' },
    { type: 'item', icon: '📋', label: 'Lihat log', sub: '' },
    { type: 'sep',  label: '' },
    { type: 'item', icon: '✏️ ', label: 'Edit nama / instruksi', sub: '' },
    { type: 'item', icon: '🗑 ', label: 'Hapus agent', sub: '' },
    { type: 'item', icon: '← ', label: 'Kembali', sub: '' },
  ];

  const idx = await promptSelect(items);
  if (idx === null || idx === items.length - 1) return;

  if (idx === 0) {
    // Setup token
    const rl2 = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const current = agent.telegramToken;
      if (current) {
        const masked = current.slice(0, 8) + '…' + current.slice(-4);
        console.log(`\n  ${DM}Token saat ini: ${masked}${RS}`);
      }
      const tokenInput = await ask(rl2, `\n  ${C}Bot Token baru${RS} (dari @BotFather): `);
      if (!tokenInput) { console.log(`\n  ${DM}Tidak ada perubahan.${RS}\n`); return; }

      console.log(`\n  ${Y}⟳${RS}  Memverifikasi token…`);
      const res  = await fetch(`https://api.telegram.org/bot${tokenInput}/getMe`);
      const data = await res.json() as { ok: boolean; result?: { username: string; first_name: string } };
      if (!data.ok) {
        console.log(`  ${R}✗${RS}  Token tidak valid.\n`);
        return;
      }
      console.log(`  ${G}✓${RS}  Terhubung ke ${B}@${data.result!.username}${RS}\n`);
      updateBotAgent(agentId, { telegramToken: tokenInput });
      console.log(`  ${G}✓${RS}  Token disimpan.\n`);

      // Restart bot if it was running
      if (isRunning) {
        stopAgentBot(agentId);
        await new Promise((r) => setTimeout(r, 500));
        startAgentBot(agentId);
        console.log(`  ${G}✓${RS}  Bot di-restart dengan token baru.\n`);
      }
    } catch (err) {
      console.log(`\n  ${R}✗${RS}  Error: ${err instanceof Error ? err.message : String(err)}\n`);
    } finally { rl2.close(); }

  } else if (idx === 1) {
    // Start / Stop
    if (isRunning) {
      const r = stopAgentBot(agentId);
      console.log(r.stopped
        ? `\n  ${G}✓${RS}  Bot dihentikan ${DM}(PID ${r.pid})${RS}\n`
        : `\n  ${DM}Bot tidak berjalan.${RS}\n`);
    } else {
      if (!hasToken) {
        console.log(`\n  ${R}✗${RS}  Tambahkan token Telegram terlebih dahulu (opsi "Setup / ganti token").\n`);
        return;
      }
      const r = startAgentBot(agentId);
      if (r.started)      console.log(`\n  ${G}✓${RS}  Bot berjalan di background ${DM}(PID ${r.pid})${RS}\n`);
      else if (r.already) console.log(`\n  ${G}●${RS}  Bot sudah berjalan ${DM}(PID ${r.pid})${RS}\n`);
      else                console.log(`\n  ${R}✗${RS}  Gagal menjalankan bot.\n`);
    }
    await new Promise((r) => setTimeout(r, 1000));

  } else if (idx === 2) {
    // Status
    const st  = agentBotStatus(agentId);
    const dot = st === 'running' ? `${G}●${RS}` : `${DM}○${RS}`;
    const lbl = st === 'running' ? `${G}running${RS}` : `${DM}stopped${RS}`;
    console.log(`\n  ${dot}  ${B}${agent.name}${RS} — ${lbl}`);
    if (agent.telegramToken) {
      const masked = agent.telegramToken.slice(0, 8) + '…' + agent.telegramToken.slice(-4);
      console.log(`  ${DM}Token: ${masked}${RS}`);
    }
    console.log('');
    await new Promise((r) => setTimeout(r, 1500));

  } else if (idx === 3) {
    // Log
    runAgentLog(agentId, 30);
    await new Promise((r) => setTimeout(r, 3000));

  } else if (idx === 5) {
    // Edit
    const rl2 = createInterface({ input: process.stdin, output: process.stdout });
    try {
      console.log(`\n  ${B}Edit Agent${RS}  ${DM}(Enter untuk tidak mengubah)${RS}\n`);
      const newName  = await ask(rl2, `  Nama ${DM}[${agent.name}]${RS}: `);
      const newDesc  = await ask(rl2, `  Deskripsi ${DM}[${agent.description || 'kosong'}]${RS}: `);
      const newInstr = await ask(rl2, `  Instruksi ${DM}[Enter untuk tidak ubah]${RS}: `);
      updateBotAgent(agentId, {
        ...(newName  ? { name:        newName  } : {}),
        ...(newDesc  ? { description: newDesc  } : {}),
        ...(newInstr ? { instruction: newInstr } : {}),
      });
      console.log(`\n  ${G}✓${RS}  Agent diperbarui.\n`);
    } finally { rl2.close(); }

  } else if (idx === 6) {
    // Delete
    const rl2 = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const confirm = await ask(rl2, `\n  Hapus agent ${B}${agent.name}${RS}? ${DM}(y/N)${RS}: `);
      if (confirm.toLowerCase() === 'y') {
        if (isRunning) stopAgentBot(agentId);
        deleteBotAgent(agentId);
        console.log(`\n  ${G}✓${RS}  Agent ${B}${agent.name}${RS} dihapus.\n`);
      } else {
        console.log(`\n  ${DM}Dibatalkan.${RS}\n`);
      }
    } finally { rl2.close(); }
  }
}

// ─── Log viewer ───────────────────────────────────────────────────────────────

export function runAgentLog(agentId: string, lines = 50): void {
  const logFile = telegramLogFile(agentId);
  if (!existsSync(logFile)) {
    console.log(`\n  ${DM}Log belum ada. Bot belum pernah dijalankan.${RS}\n`);
    return;
  }
  const content = readFileSync(logFile, 'utf-8');
  const all     = content.split('\n').filter(Boolean);
  const tail    = all.slice(-lines);
  console.log(`\n  ${DM}── log bot (${tail.length} baris terakhir) ──${RS}\n`);
  tail.forEach((l) => console.log(`  ${DM}${l}${RS}`));
  console.log('');
}

// ─── Main Telegram menu (list of agents) ─────────────────────────────────────

export async function runTelegramMenu(): Promise<void> {
  while (true) {
    const agents = listBotAgents();

    const items: SelectItem[] = [
      { type: 'sep', label: 'AI Agent Bot' },
      ...agents.map((a) => {
        const st      = agentBotStatus(a.id);
        const running = st === 'running';
        const dot     = running ? `${G}●${RS}` : `${DM}○${RS}`;
        const sub     = a.telegramToken
          ? (running ? 'berjalan' : 'token terkonfigurasi')
          : 'token belum dikonfigurasi';
        return { type: 'item' as const, icon: dot, label: a.name, sub };
      }),
      { type: 'sep', label: '' },
      { type: 'item', icon: '+ ', label: 'Buat agent baru', sub: '' },
      { type: 'item', icon: '← ', label: 'Kembali', sub: '' },
    ];

    const idx = await promptSelect(items);
    if (idx === null) return;

    // Separator at index 0 is not selectable — map real items
    // items[0] = sep, items[1..agents.length] = agents, then sep, create, back
    const agentStartIdx = 1;
    const createIdx     = agentStartIdx + agents.length + 1; // +1 for the mid-sep
    const backIdx       = createIdx + 1;

    if (idx === backIdx || idx === null) return;

    if (idx >= agentStartIdx && idx < agentStartIdx + agents.length) {
      const agent = agents[idx - agentStartIdx]!;
      await runAgentDetail(agent.id);
      // Loop back to refresh status badges

    } else if (idx === createIdx) {
      const rl2 = createInterface({ input: process.stdin, output: process.stdout });
      try {
        const newAgent = await createAgentWizard(rl2);
        if (newAgent) {
          console.log(`\n  ${G}✓${RS}  Agent ${B}${newAgent.name}${RS} dibuat.\n`);
          if (newAgent.telegramToken) {
            const r = startAgentBot(newAgent.id);
            if (r.started) console.log(`  ${G}✓${RS}  Bot berjalan di background ${DM}(PID ${r.pid})${RS}\n`);
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      } finally { rl2.close(); }
    }
  }
}

// ─── runTelegramStart (called by background daemon spawn) ─────────────────────

export async function runTelegramStart(agentId: string): Promise<void> {
  const agent = getBotAgentById(agentId);
  if (!agent?.telegramToken) {
    process.stderr.write(`[telegram] Agent ${agentId} not found or has no token\n`);
    process.exit(1);
  }

  // Inject agent identity into env so planner/validator use the right persona
  process.env['TELEGRAM_BOT_TOKEN']    = agent.telegramToken;
  process.env['BOT_AGENT_NAME']        = agent.name;
  process.env['BOT_AGENT_TONE']        = agent.tone;
  process.env['BOT_AGENT_INSTRUCTION'] = agent.instruction;

  // Allow logger output in this background process
  delete process.env['LCLAW_SILENT'];

  // Redirect stdout + stderr to per-agent log file
  const logFile = telegramLogFile(agentId);
  const writeToLog = (chunk: string | Uint8Array): boolean => {
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf-8');
    try { appendFileSync(logFile, text); } catch { /* ignore */ }
    return true;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.stdout as any).write = writeToLog;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.stderr as any).write = writeToLog;

  const { startTelegramBot } = await import('../integrations/telegram.js');
  await startTelegramBot();
}

// ─── Legacy exports (used by postinstall + old code paths) ───────────────────

/** @deprecated — use runTelegramMenu() */
export async function runTelegramSetupWizard(): Promise<void> {
  await runTelegramMenu();
}
export function runTelegramStop(): void {
  const agents = listBotAgents();
  agents.forEach((a) => { if (agentBotStatus(a.id) === 'running') stopAgentBot(a.id); });
}
export function runTelegramStatus(): void {
  const agents = listBotAgents();
  if (!agents.length) { console.log(`\n  ${DM}Belum ada agent. Buat via menu Telegram.${RS}\n`); return; }
  console.log('');
  agents.forEach((a) => {
    const st  = agentBotStatus(a.id);
    const dot = st === 'running' ? `${G}●${RS}` : `${DM}○${RS}`;
    console.log(`  ${dot}  ${B}${a.name}${RS} — ${st}`);
  });
  console.log('');
}
export function runTelegramLog(lines = 50): void {
  const agents = listBotAgents();
  if (!agents.length) { console.log(`\n  ${DM}Belum ada agent.${RS}\n`); return; }
  // Show log of first running agent, or first agent
  const target = agents.find((a) => agentBotStatus(a.id) === 'running') ?? agents[0];
  if (target) runAgentLog(target.id, lines);
}
