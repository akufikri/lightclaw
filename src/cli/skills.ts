import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import {
  listSkills, toggleSkill, addCustomSkill, deleteSkill,
} from '../core/skillStore.js';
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
  return new Promise((resolve) => rl.question(q, resolve));
}

// ─── List + toggle ────────────────────────────────────────────────────────────

export async function runSkillsWizard(): Promise<void> {
  while (true) {
    const skills = listSkills();
    const builtins = skills.filter((s) => s.type === 'builtin');
    const customs  = skills.filter((s) => s.type === 'custom');

    console.log('');
    console.log(`  ${B}Skills${RS}  ${DM}— kapabilitas tambahan untuk AI${RS}`);
    console.log(`  ${DM}${'─'.repeat(50)}${RS}`);

    // Build menu
    const items: SelectItem[] = [];
    const ids: string[] = [];

    items.push({ type: 'sep', label: 'Built-in' });
    for (const s of builtins) {
      const badge = s.enabled ? `${G}ON ${RS}` : `${DM}OFF${RS}`;
      items.push({ type: 'item', icon: badge, label: s.name, sub: s.description });
      ids.push(s.id);
    }

    items.push({ type: 'sep', label: 'Custom' });
    if (customs.length === 0) {
      items.push({ type: 'item', icon: DM + '+'  + RS, label: 'Tambah skill baru', sub: 'dari file .md atau .pdf' });
      ids.push('__add__');
    } else {
      for (const s of customs) {
        const badge = s.enabled ? `${G}ON ${RS}` : `${DM}OFF${RS}`;
        const src   = s.filePath ? `${DM}${s.filePath.split('/').pop()}${RS}` : `${DM}manual${RS}`;
        items.push({ type: 'item', icon: badge, label: s.name, sub: `${s.description}  ${src}` });
        ids.push(s.id);
      }
      items.push({ type: 'item', icon: `${C}+${RS}`, label: 'Tambah skill baru', sub: 'dari file .md atau .pdf' });
      ids.push('__add__');
    }

    items.push({ type: 'sep', label: '' });
    items.push({ type: 'item', icon: '←', label: 'Kembali ke menu', sub: '' });
    ids.push('__back__');

    console.log(`  ${DM}↑ ↓ pilih  ·  Enter konfirmasi  ·  ESC kembali${RS}\n`);

    const idx = await promptSelect(items);

    // ESC or "back"
    if (idx === null) return;

    // Map to skill id
    let idIdx = 0;
    let chosenId = '__back__';
    for (let i = 0; i <= idx; i++) {
      if (items[i]?.type === 'item') {
        if (i === idx) chosenId = ids[idIdx] ?? '__back__';
        idIdx++;
      }
    }

    if (chosenId === '__back__') return;

    if (chosenId === '__add__') {
      await addCustomSkillWizard();
      continue;
    }

    // Toggle skill
    const skill = skills.find((s) => s.id === chosenId);
    if (!skill) continue;

    if (skill.type === 'custom') {
      // Custom: show sub-menu (toggle / delete)
      console.log('');
      const sub: SelectItem[] = [
        { type: 'item', icon: skill.enabled ? `${DM}OFF${RS}` : `${G}ON ${RS}`, label: skill.enabled ? 'Nonaktifkan' : 'Aktifkan', sub: '' },
        { type: 'item', icon: `${R}✕${RS}`, label: 'Hapus skill ini', sub: '' },
        { type: 'item', icon: '←', label: 'Batal', sub: '' },
      ];
      const subIdx = await promptSelect(sub);
      if (subIdx === null || subIdx === 4) continue;
      if (subIdx === 0) {
        toggleSkill(skill.id, !skill.enabled);
        console.log(`\n  ${G}✓${RS}  ${skill.name} → ${skill.enabled ? 'nonaktif' : 'aktif'}\n`);
      } else if (subIdx === 2) {
        deleteSkill(skill.id);
        console.log(`\n  ${G}✓${RS}  Skill "${skill.name}" dihapus.\n`);
      }
    } else {
      // Built-in: just toggle
      toggleSkill(skill.id, !skill.enabled);
      const next = !skill.enabled;
      console.log(`\n  ${next ? G + '✓' : DM + '○'}${RS}  ${B}${skill.name}${RS} → ${next ? `${G}aktif${RS}` : `${DM}nonaktif${RS}`}\n`);

      // Special: browser skill syncs with persona.allowBrowsing
      if (skill.id === 'builtin:browser') {
        try {
          const { loadPersona, savePersona } = await import('../core/persona.js');
          const p = loadPersona();
          savePersona({ ...p, allowBrowsing: next });
        } catch { /* ignore */ }
      }
    }
  }
}

// ─── Add custom skill wizard ──────────────────────────────────────────────────

async function addCustomSkillWizard(): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });

  console.log('');
  console.log(`  ${B}Tambah Custom Skill${RS}`);
  console.log(`  ${DM}${'─'.repeat(40)}${RS}`);
  console.log(`  ${DM}Format yang didukung: .md  .txt  .pdf${RS}\n`);

  const source = await ask(rl, `  ${C}Pilih cara:${RS}\n  ${C}1${RS}  Upload file (.md / .pdf)\n  ${C}2${RS}  Ketik langsung\n\n  Pilih [1/2]: `);

  let name        = '';
  let description = '';
  let content     = '';
  let filePath: string | undefined;

  if (source.trim() === '1') {
    const fp = (await ask(rl, `\n  ${C}Path file${RS} (absolut atau relatif): `)).trim();
    if (!existsSync(fp)) {
      console.log(`\n  ${R}✗${RS}  File tidak ditemukan: ${fp}\n`);
      rl.close();
      return;
    }
    const ext = fp.split('.').pop()?.toLowerCase() ?? '';
    if (!['md', 'txt', 'pdf'].includes(ext)) {
      console.log(`\n  ${R}✗${RS}  Format tidak didukung. Gunakan .md, .txt, atau .pdf\n`);
      rl.close();
      return;
    }

    filePath = fp;
    console.log(`\n  ${Y}⟳${RS}  Membaca file…`);
    // Content will be extracted by addCustomSkill

    name        = (await ask(rl, `  ${C}Nama skill${RS}: `)).trim();
    description = (await ask(rl, `  ${C}Deskripsi singkat${RS}: `)).trim();
  } else {
    name        = (await ask(rl, `  ${C}Nama skill${RS}: `)).trim();
    description = (await ask(rl, `  ${C}Deskripsi singkat${RS}: `)).trim();
    console.log(`  ${C}Konten skill${RS} ${DM}(instruksi/pengetahuan untuk AI, ketik lalu tekan Enter 2x):${RS}`);
    const lines: string[] = [];
    let empty = 0;
    rl.on('line', (line) => {
      if (line === '') { empty++; } else { empty = 0; lines.push(line); }
      if (empty >= 2) rl.close();
    });
    await new Promise<void>((resolve) => rl.once('close', resolve));
    content = lines.join('\n');
  }

  rl.close();

  if (!name) { console.log(`\n  ${R}✗${RS}  Nama wajib diisi.\n`); return; }

  try {
    const skill = await addCustomSkill({
      name,
      description,
      ...(filePath  ? { filePath }  : {}),
      ...(content   ? { content }   : {}),
    });
    const words = (skill.content ?? '').split(/\s+/).length;
    console.log(`\n  ${G}✓${RS}  Skill ${B}${skill.name}${RS} ditambahkan  ${DM}(${words} kata)${RS}\n`);
  } catch (e) {
    console.log(`\n  ${R}✗${RS}  Gagal: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}
