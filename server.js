import http from 'node:http';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bersihkanRuang, JENIS_DOKUMEN, RuangDokumen, siapkanAlat } from './dokumen.js';
import { daftarMesin, panggil } from './mesin.js';
import { ambilJson, jalankan } from './orkestra.js';
import { GudangTim, SalahIsi, tulisJson } from './tim.js';

const AKAR = path.dirname(fileURLToPath(import.meta.url));
// Tempat data dan hasil. Aplikasi desktop terpasang di folder lain, jadi ia menentukannya sendiri.
const DASAR = process.env.TIM_AI_DASAR || AKAR;
const DATA = process.env.TIM_AI_DATA || path.join(DASAR, 'data');
let PORT = 0;
const JALAN = path.join(DATA, 'jalan');
mkdirSync(JALAN, { recursive: true });

const gudang = new GudangTim(path.join(DATA, 'organisasi.json'), path.join(DATA, 'tim.json'));
let mesin = null;
const memuatMesin = daftarMesin().then((m) => { mesin = m; });
const memuatAlat = siapkanAlat(DATA).catch((e) => ({ siap: false, sebab: e.message }));

// --- catatan pekerjaan ---
const semuaJalan = new Map();
for (const f of readdirSync(JALAN).filter((n) => n.endsWith('.json'))) {
  try {
    const r = JSON.parse(readFileSync(path.join(JALAN, f), 'utf8'));
    if (r.status === 'berjalan') {
      r.status = 'terputus';
      r.galat = 'Aplikasi ditutup saat tim masih bekerja';
      for (const l of r.langkah) if (l.status === 'berjalan') l.status = 'dihentikan';
      tulisJson(path.join(JALAN, f), r);
      try { bersihkanRuang(r.folder); } catch { /* dibersihkan saat folder dipakai lagi */ }
    }
    semuaJalan.set(r.id, r);
  } catch (e) { console.error(`Catatan ${f} tidak terbaca: ${e.message}`); }
}
let sedang = null; // { run, kendali }

const kunci = (p) => path.resolve(p).toLowerCase();
const diDalam = (anak, induk) => kunci(anak) === kunci(induk) || kunci(anak).startsWith(kunci(induk) + path.sep);

function tentukanFolder(masukan, brief) {
  const s = String(masukan || '').trim().replace(/^"|"$/g, '');
  if (!s) {
    const slug = brief.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'pekerjaan';
    const d = new Date();
    const cap = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    let f = path.join(DASAR, 'hasil', `${cap}-${slug}`);
    for (let i = 2; existsSync(f); i++) f = path.join(DASAR, 'hasil', `${cap}-${slug}-${i}`);
    mkdirSync(f, { recursive: true });
    return f;
  }
  if (!path.isAbsolute(s)) throw new SalahIsi('Tulis alamat folder lengkap, misalnya C:\\Users\\nama\\Documents\\proyek');
  if (!existsSync(s) || !statSync(s).isDirectory()) throw new SalahIsi('Folder kerja tidak ditemukan');
  const f = path.resolve(s);
  const rumah = [homedir(), process.env.OneDrive, process.env.OneDriveCommercial].filter(Boolean); // Documents dan Desktop bisa dialihkan ke OneDrive
  const terlaluLuas = [...rumah, ...rumah.flatMap((r) => ['Documents', 'Downloads', 'Desktop'].map((n) => path.join(r, n))), process.env.SystemRoot || 'C:\\Windows'];
  if (path.parse(f).root === f || terlaluLuas.some((t) => diDalam(t, f))) throw new SalahIsi('Folder itu terlalu luas. Pilih satu folder proyek saja');
  if ([AKAR, DASAR].some((a) => diDalam(f, a)) && !diDalam(f, path.join(DASAR, 'hasil'))) throw new SalahIsi('Folder aplikasi ini tidak boleh dipakai sebagai folder kerja');
  return f;
}

// Lampiran disalin ke folder kerja, jadi file aslinya tidak pernah disentuh agen.
const JENIS_LAMPIRAN = [...JENIS_DOKUMEN, 'txt', 'md', 'csv', 'json', 'png', 'jpg', 'jpeg'];
function periksaLampiran(daftar) {
  if (!Array.isArray(daftar) || daftar.length > 30) throw new SalahIsi('Maksimal 30 lampiran');
  let total = 0;
  for (const f of daftar) {
    if (typeof f !== 'string' || !path.isAbsolute(f) || !existsSync(f) || !statSync(f).isFile()) throw new SalahIsi(`Lampiran tidak ditemukan: ${path.basename(String(f))}`);
    if (!JENIS_LAMPIRAN.includes(path.extname(f).slice(1).toLowerCase())) throw new SalahIsi(`Jenis file ini belum didukung: ${path.basename(f)}`);
    total += statSync(f).size;
  }
  if (total > 500e6) throw new SalahIsi('Lampiran lebih dari 500 MB. Pakai "Pilih folder" saja');
  return daftar;
}
function salinLampiran(daftar, folder) {
  if (!daftar.length) return;
  const bahan = path.join(folder, 'bahan');
  mkdirSync(bahan, { recursive: true });
  for (const f of daftar) {
    const { name, ext } = path.parse(f);
    let t = path.join(bahan, name + ext);
    for (let i = 2; existsSync(t); i++) t = path.join(bahan, `${name} (${i})${ext}`);
    copyFileSync(f, t);
  }
}

async function mulai({ brief, folder, mulaiDari, batasPanggilan, lampiran = [] }) {
  const alat = await memuatAlat;
  if (sedang) throw new SalahIsi('Tim masih mengerjakan brief lain. Tunggu selesai atau hentikan dulu');
  const b = String(brief || '').trim();
  if (b.length < 5) throw new SalahIsi('Brief belum diisi');
  const tim = structuredClone(gudang.agen);
  if (!tim.some((a) => a.id === mulaiDari)) throw new SalahIsi('Pilih siapa yang menerima brief');
  periksaLampiran(lampiran);
  const { nama, aturan } = gudang.aktif;
  const run = {
    id: `${Date.now()}`, brief: b.slice(0, 20_000), folder: tentukanFolder(folder, b), mulaiDari, tim, organisasi: { nama, aturan },
    batasPanggilan: Math.min(100, Math.max(1, Math.trunc(Number(batasPanggilan)) || 30)), status: 'berjalan', dibuat: Date.now(), langkah: [],
  };
  salinLampiran(lampiran, run.folder);
  semuaJalan.set(run.id, run);
  const simpan = () => { try { tulisJson(path.join(JALAN, `${run.id}.json`), run); } catch (e) { console.error('Gagal menyimpan:', e.message); } };
  let jam = null;
  const berubah = () => { jam ??= setTimeout(() => { jam = null; simpan(); }, 1000); };
  const kendali = new AbortController();
  sedang = { run, kendali };
  simpan();
  const dokumen = alat.siap ? new RuangDokumen({ folder: run.folder, alat: alat.alat, signal: kendali.signal }) : null;
  if (!dokumen) run.dokumen = { galat: alat.sebab };
  jalankan(run, { panggil, signal: kendali.signal, berubah, dokumen })
    .catch((e) => { run.status = 'gagal'; run.galat = e.message; })
    .finally(() => { clearTimeout(jam); simpan(); sedang = null; });
  return run;
}

async function susunDenganAI(permintaan) {
  const minta = String(permintaan || '').trim().slice(0, 2000);
  if (minta.length < 3) throw new SalahIsi('Tulis dulu agen seperti apa yang diinginkan');
  const folder = path.join(DATA, 'kosong');
  mkdirSync(folder, { recursive: true });
  const { teks } = await panggil({
    mesin: 'claude', model: 'claude-sonnet-5-6', effort: 'low', akses: 'baca', folder, menit: 2,
    prompt: `Susun uraian jabatan untuk satu agen AI dalam tim "${gudang.aktif.nama}". Bahasa Indonesia, ringkas, konkret, satu butir per baris.

Permintaan: ${minta}

Anggota tim yang sudah ada: ${gudang.agen.map((a) => a.nama).join('; ')}

Jawab HANYA satu objek JSON:
{"nama": "<nama panggilan - jabatan>", "tugas": "<3-4 baris>", "boleh": "<3-5 baris>", "tidakBoleh": "<3-6 baris>", "acuan": "<0-3 buku, standar, atau panduan yang benar-benar ada, satu per baris>", "akses": "<baca | perintah | tulis>"}
Pilih akses paling sempit yang cukup: "baca" hanya membaca, "perintah" membaca dan menjalankan tes, "tulis" membuat atau mengubah file, termasuk dokumen Word, Excel, PDF, dan CAD. Pisahkan baris dengan \\n. Jangan pakai alat apa pun.`,
  });
  const o = ambilJson(teks);
  if (!o?.nama || !o.tugas) throw new Error('AI tidak memberi draf yang bisa dibaca. Coba lagi');
  const s = (v) => (Array.isArray(v) ? v.join('\n') : String(v ?? ''));
  return { nama: s(o.nama), tugas: s(o.tugas), boleh: s(o.boleh), tidakBoleh: s(o.tidakBoleh), acuan: s(o.acuan), akses: ['baca', 'perintah', 'tulis'].includes(o.akses) ? o.akses : 'baca' };
}

// --- HTTP ---
const JENIS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const BERKAS = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css', '/ikon.svg': 'ikon.svg' };

async function badan(req) {
  let s = '';
  for await (const d of req.setEncoding('utf8')) { s += d; if (s.length > 200_000) throw new SalahIsi('Isian terlalu besar'); }
  try { return s ? JSON.parse(s) : {}; } catch { throw new SalahIsi('Isian tidak terbaca'); }
}
const ambilJalan = (id) => { const r = semuaJalan.get(id); if (!r) throw new SalahIsi('Catatan tidak ditemukan'); return r; };

const RUTE = [
  ['GET', /^\/api\/tim$/, () => gudang.agen],
  ['POST', /^\/api\/tim$/, async (req) => gudang.tambah(await badan(req))],
  ['PUT', /^\/api\/tim\/([\w-]+)$/, async (req, id) => gudang.ubah(id, await badan(req))],
  ['DELETE', /^\/api\/tim\/([\w-]+)$/, (req, id) => { gudang.hapus(id); return gudang.agen; }],
  ['GET', /^\/api\/organisasi$/, () => gudang.ringkas()],
  ['POST', /^\/api\/organisasi$/, async (req) => { gudang.buatOrganisasi(await badan(req)); return gudang.ringkas(); }],
  ['PUT', /^\/api\/organisasi\/([\w-]+)$/, async (req, id) => { gudang.ubahOrganisasi(id, await badan(req)); return gudang.ringkas(); }],
  ['DELETE', /^\/api\/organisasi\/([\w-]+)$/, (req, id) => { gudang.hapusOrganisasi(id); return gudang.ringkas(); }],
  ['POST', /^\/api\/organisasi\/([\w-]+)\/aktif$/, (req, id) => { gudang.pilihOrganisasi(id); return gudang.ringkas(); }],
  ['GET', /^\/api\/alat$/, async () => { const { siap, sebab } = await memuatAlat; return { siap, sebab, jenis: JENIS_LAMPIRAN }; }],
  ['GET', /^\/api\/mesin$/, async () => { await memuatMesin; return mesin; }],
  ['POST', /^\/api\/susun$/, async (req) => susunDenganAI((await badan(req)).permintaan)],
  ['GET', /^\/api\/jalan$/, () => [...semuaJalan.values()].sort((a, b) => b.dibuat - a.dibuat)
    .map(({ id, brief, status, dibuat, selesai }) => ({ id, brief: brief.slice(0, 140), status, dibuat, selesai }))],
  ['POST', /^\/api\/jalan$/, async (req) => mulai(await badan(req))],
  ['GET', /^\/api\/jalan\/(\d+)$/, (req, id) => ambilJalan(id)],
  ['POST', /^\/api\/jalan\/(\d+)\/henti$/, (req, id) => { if (sedang?.run.id === id) sedang.kendali.abort(); return ambilJalan(id); }],
  ['POST', /^\/api\/jalan\/(\d+)\/buka$/, (req, id) => {
    const { folder } = ambilJalan(id);
    if (!existsSync(folder)) throw new SalahIsi('Folder sudah tidak ada');
    spawn('explorer.exe', [folder], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true };
  }],
];

const server = http.createServer(async (req, res) => {
  const kirim = (kode, isi) => { res.writeHead(kode, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(isi)); };
  // Server ini bisa menjalankan perintah di komputer, jadi hanya halaman miliknya sendiri yang dilayani.
  const inang = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  if (!inang.includes(req.headers.host)) return kirim(403, { galat: 'Ditolak' });
  if (req.headers.origin && !inang.some((h) => req.headers.origin === `http://${h}`)) return kirim(403, { galat: 'Ditolak' });
  if (req.method !== 'GET' && !/^application\/json/.test(req.headers['content-type'] || '')) return kirim(415, { galat: 'Ditolak' });

  const { pathname } = new URL(req.url, 'http://x');
  if (req.method === 'GET' && Object.hasOwn(BERKAS, pathname)) {
    const f = BERKAS[pathname];
    res.writeHead(200, {
      'content-type': JENIS[path.extname(f)], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
    });
    return res.end(readFileSync(path.join(AKAR, 'public', f)));
  }
  for (const [cara, pola, tangani] of RUTE) {
    const m = req.method === cara && pathname.match(pola);
    if (!m) continue;
    try { return kirim(200, await tangani(req, m[1])); } catch (e) {
      return kirim(e instanceof SalahIsi ? 400 : 500, { galat: e.message });
    }
  }
  kirim(404, { galat: 'Tidak ditemukan' });
});

/** Menyalakan server. Port 0 berarti memakai port kosong mana saja. */
export const nyalakan = (port = 4780) => new Promise((ok, gagal) => {
  server.once('error', gagal);
  server.listen(port, '127.0.0.1', () => {
    server.off('error', gagal);
    PORT = server.address().port;
    ok(`http://127.0.0.1:${PORT}`);
  });
});

export const sedangBekerja = () => Boolean(sedang);

/** Menghentikan agen yang masih hidup, supaya tidak ada yang terus menulis di belakang. */
export async function hentikanSemua(batasMs = 4000) {
  sedang?.kendali.abort();
  for (const akhir = Date.now() + batasMs; sedang && Date.now() < akhir;) await new Promise((r) => setTimeout(r, 50));
}

// Dijalankan langsung lewat `npm start`, tanpa jendela desktop.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const tanda of ['SIGINT', 'SIGHUP', 'SIGBREAK']) process.on(tanda, () => hentikanSemua().finally(() => process.exit(0)));
  nyalakan(Number(process.env.TIM_AI_PORT) || 4780).then(
    (alamat) => console.log(`Tim AI menyala di ${alamat}\nCtrl+C untuk mematikan.`),
    (e) => { console.error(e.code === 'EADDRINUSE' ? 'Port sudah dipakai. Mungkin Tim AI sudah menyala.' : e.message); process.exit(1); },
  );
}
