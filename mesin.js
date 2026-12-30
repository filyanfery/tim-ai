// Penghubung ke CLI agen: menyusun perintah, membaca aliran keluarannya, dan menegakkan hak akses.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const HAK_AKSES = ['baca', 'perintah', 'tulis'];

// Di aplikasi desktop, process.execPath adalah Tim AI.exe, bukan Node.
const NODE = process.versions.electron ? cariDiPath('node.exe') || 'C:\\Program Files\\nodejs\\node.exe' : process.execPath;
const NPM = path.join(process.env.APPDATA || path.join(homedir(), 'AppData', 'Roaming'), 'npm', 'node_modules');

export function cariDiPath(nama, kecuali = null) {
  for (const d of (process.env.PATH || '').split(path.delimiter)) {
    if (d && !kecuali?.test(d) && existsSync(path.join(d, nama))) return path.join(d, nama);
  }
  return null;
}
const adaBerkas = (p) => (existsSync(p) ? p : null);

// Shim .cmd dari npm tidak bisa dijalankan tanpa shell, jadi berkas aslinya dipanggil langsung.
const LOKASI = {
  claude: () => {
    const p = cariDiPath('claude.exe') || adaBerkas(path.join(homedir(), '.local', 'bin', 'claude.exe'));
    return p && [p];
  },
  codex: () => {
    const p = adaBerkas(path.join(NPM, '@openai', 'codex', 'bin', 'codex.js'));
    return p && [NODE, p];
  },
  opencode: () => {
    const exe = adaBerkas(path.join(NPM, 'opencode-ai', 'bin', 'opencode.exe'));
    if (exe) return [exe];
    const js = adaBerkas(path.join(NPM, 'opencode-ai', 'bin', 'opencode'));
    return js && [NODE, js];
  },
};

export const terpasang = (mesin) => Boolean(LOKASI[mesin]?.());

// Variabel sesi agen lain tidak boleh terbawa ke agen yang kita jalankan.
export function lingkunganBersih(asal = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(asal)) {
    if (/^(CLAUDE|T3CODE|OPENCODE|ELECTRON_RUN_AS_NODE|CODEX_)/i.test(k) && !/^(CODEX_HOME|CLAUDE_CONFIG_DIR)$/i.test(k)) continue;
    env[k] = v;
  }
  return env;
}

const GIT_TERLARANG = ['git push', 'git commit', 'git -C * push', 'git -C * commit', 'git reset --hard', 'git clean'];

export function susunPerintah({ mesin, model, effort, akses, folder }) {
  if (mesin === 'claude') {
    const alat = ['Read', 'Glob', 'Grep'];
    if (akses === 'tulis') alat.push('Write', 'Edit');
    if (akses !== 'baca') alat.push('Bash', 'PowerShell');
    const args = ['-p', '--model', model, '--output-format', 'stream-json', '--verbose', '--no-chrome',
      '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '',
      '--permission-mode', akses === 'tulis' ? 'acceptEdits' : 'dontAsk', '--tools', alat.join(',')];
    if (effort) args.push('--effort', effort);
    if (akses !== 'baca') {
      args.push('--allowedTools', 'Bash', 'PowerShell', '--disallowedTools',
        ...GIT_TERLARANG.flatMap((g) => ['Bash', 'PowerShell'].flatMap((a) => [`${a}(${g})`, `${a}(${g} *)`])));
    }
    return { args, env: {} };
  }
  if (mesin === 'codex') {
    const args = ['exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ephemeral', '--no-subagents',
      '--sandbox', akses === 'baca' ? 'read-only' : 'workspace-write', '-m', model,
      '-c', 'approval_policy="never"', '-c', 'windows.sandbox="unelevated"', '-C', folder];
    if (effort) args.push('--effort', effort);
    return { args: [...args, '-'], env: {} };
  }
  if (mesin === 'opencode') {
    const bash = akses === 'baca' ? 'deny'
      : Object.fromEntries([['*', 'allow'], ...GIT_TERLARANG.map((g) => [`${g}*`, 'deny'])]);
    const permission = {
      edit: akses === 'tulis' ? 'allow' : 'deny', bash,
      external_directory: 'deny', webfetch: 'deny', websearch: 'deny', task: 'deny', question: 'deny',
    };
    const args = ['run', '--format', 'json', '--pure', '--dir', folder, '-m', model];
    if (effort) args.push('--variant', effort);
    return { args, env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission }) } };
  }
  throw new Error(`Mesin tidak dikenal: ${mesin}`);
}

const ringkas = (s, n = 160) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

const pendek = (p) => String(p ?? '').split(/[\\/]/).slice(-2).join('/');

function namaKegiatan(alat, masukan = {}) {
  const berkas = pendek(masukan.file_path || masukan.filePath || masukan.path);
  const a = String(alat).toLowerCase();
  if (a === 'read') return `Membaca ${ringkas(berkas)}`;
  if (a === 'write') return `Menulis ${ringkas(berkas)}`;
  if (a === 'edit' || a === 'patch') return `Mengubah ${ringkas(berkas)}`;
  if (a === 'bash' || a === 'powershell') return `Menjalankan: ${ringkas(masukan.command)}`;
  if (a === 'glob' || a === 'grep') return `Mencari ${ringkas(masukan.pattern)}`;
  return `Memakai alat ${alat}`;
}

// Setiap pembaca menerima satu peristiwa JSON dan memperbarui `h` ({ teks, galat, token }).
const PEMBACA = {
  claude(e, h, catat) {
    if (e.type === 'assistant') {
      for (const c of e.message?.content || []) if (c.type === 'tool_use') catat(namaKegiatan(c.name, c.input));
    } else if (e.type === 'result') {
      if (e.is_error || e.subtype !== 'success') h.galat = ringkas(e.result || e.errors?.join('; ') || e.subtype, 500);
      else h.teks = e.result || '';
      const u = e.usage || {};
      h.token = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
    }
  },
  codex(e, h, catat) {
    if (e.type === 'item.completed' && e.item?.type === 'agent_message') h.teks = e.item.text;
    else if (e.type === 'item.started' && e.item?.type === 'command_execution') catat(`Menjalankan: ${ringkas(e.item.command)}`);
    else if (e.type === 'item.completed' && e.item?.type === 'file_change') {
      for (const c of e.item.changes || []) catat(`Mengubah ${ringkas(pendek(c.path))}`);
    } else if (e.type === 'turn.failed') h.galat = ringkas(e.error?.message || 'giliran gagal', 500);
    else if (e.type === 'error') h.peringatan = ringkas(e.message || 'galat Codex', 500);
    else if (e.type === 'turn.completed') { h.token = (e.usage?.input_tokens || 0) + (e.usage?.output_tokens || 0); h.tuntas = true; }
  },
  opencode(e, h, catat) {
    if (e.type === 'step_start') h.teks = '';
    else if (e.type === 'text') h.teks = (h.teks || '') + (e.part?.text || '');
    else if (e.type === 'tool_use') catat(namaKegiatan(e.part?.tool, e.part?.state?.input));
    else if (e.type === 'step_finish') h.token = (h.token || 0) + (e.part?.tokens?.total || 0);
    else if (e.type === 'error') h.galat = ringkas(e.error?.data?.message || e.error?.name || 'galat OpenCode', 500);
  },
};

export function bacaAliran(mesin, catat = () => {}) {
  const h = { teks: '', galat: null, token: 0 };
  let sisa = '';
  const baris = (b) => {
    if (!b.trim().startsWith('{')) return;
    let e;
    try { e = JSON.parse(b); } catch { return; }
    PEMBACA[mesin](e, h, catat);
  };
  return {
    hasil: h,
    tambah(potongan) {
      sisa += potongan;
      const semua = sisa.split('\n');
      sisa = semua.pop();
      semua.forEach(baris);
    },
    tutup() { baris(sisa); sisa = ''; return h; },
  };
}

export function matikan(anak) {
  if (anak.exitCode !== null || !anak.pid) return;
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(anak.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else anak.kill('SIGKILL');
}

export class Dihentikan extends Error {}

function sekali({ mesin, prompt, folder, signal, menit, catat, ...pilihan }) {
  return new Promise((selesai, gagal) => {
    if (signal?.aborted) return gagal(new Dihentikan('Dihentikan'));
    const lokasi = LOKASI[mesin]?.();
    if (!lokasi) return gagal(new Error(`${mesin} tidak terpasang di komputer ini`));
    const { args, env } = susunPerintah({ mesin, folder, ...pilihan });
    let adaKegiatan = false;
    const aliran = bacaAliran(mesin, (t) => { adaKegiatan = true; catat?.(t); });
    const anak = spawn(lokasi[0], [...lokasi.slice(1), ...args], {
      cwd: folder,
      // PWD diisi karena OpenCode lebih percaya PWD daripada direktori prosesnya.
      env: { ...lingkunganBersih(), ...env, PWD: folder }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let galatStd = '';
    let sebab = null;
    const henti = () => { sebab = new Dihentikan('Dihentikan'); matikan(anak); };
    const jam = setTimeout(() => { sebab = new Error(`Melewati batas waktu ${menit} menit`); matikan(anak); }, menit * 60_000);
    signal?.addEventListener('abort', henti, { once: true });
    anak.stdout.setEncoding('utf8').on('data', (d) => aliran.tambah(d));
    anak.stderr.setEncoding('utf8').on('data', (d) => { galatStd = (galatStd + d).slice(-4000); });
    anak.stdin.on('error', () => {}); // proses bisa mati sebelum selesai membaca
    anak.stdin.end(prompt);
    const bereskan = () => { clearTimeout(jam); signal?.removeEventListener('abort', henti); };
    anak.on('error', (e) => { bereskan(); gagal(e); });
    anak.on('close', (kode) => {
      bereskan();
      const h = aliran.tutup();
      if (sebab) return gagal(sebab);
      const pesan = h.galat || (!h.teks?.trim() && (h.peringatan || ringkas(galatStd, 500) || `Tidak ada jawaban (kode keluar ${kode})`));
      if (pesan) return gagal(Object.assign(new Error(pesan), { bolehUlang: !adaKegiatan }));
      selesai({ teks: h.teks.trim(), token: h.token });
    });
  });
}

const jeda = (ms, signal) => new Promise((ok) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true });
});

// Gangguan sesaat dicoba ulang sekali, hanya bila agen belum sempat mengerjakan apa pun.
export async function panggil(opsi) {
  try {
    return await sekali(opsi);
  } catch (e) {
    if (!e.bolehUlang || /limit|quota|balance|auth|login|credit/i.test(e.message)) throw e;
    opsi.catat?.(`Gangguan: ${e.message}. Mencoba sekali lagi.`);
    await jeda(3000, opsi.signal);
    return sekali(opsi);
  }
}

function keluaran(mesin, args) {
  return new Promise((ok) => {
    const l = LOKASI[mesin]();
    if (!l) return ok('');
    let s = '';
    const a = spawn(l[0], [...l.slice(1), ...args], { env: lingkunganBersih(), windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const jam = setTimeout(() => matikan(a), 30_000);
    a.stdout.setEncoding('utf8').on('data', (d) => { s += d; });
    a.on('error', () => ok(''));
    a.on('close', () => { clearTimeout(jam); ok(s); });
  });
}

export async function daftarMesin() {
  const [cx, oc] = await Promise.all([keluaran('codex', ['debug', 'models']), keluaran('opencode', ['models'])]);
  let codex = [];
  try { codex = JSON.parse(cx).models.filter((m) => m.visibility === 'list').map((m) => m.slug); } catch { /* daftar kosong: model diketik manual */ }
  return {
    claude: { nama: 'Claude Code', terpasang: terpasang('claude'), effort: ['low', 'medium', 'high', 'xhigh', 'max'],
      model: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2'] },
    codex: { nama: 'Codex', terpasang: terpasang('codex'), effort: ['low', 'medium', 'high', 'xhigh', 'max'], model: codex },
    opencode: { nama: 'OpenCode', terpasang: terpasang('opencode'), effort: ['low', 'medium', 'high', 'max'],
      model: oc.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[\w.-]+\/\S+$/.test(s)) },
  };
}
