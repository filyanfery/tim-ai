// Alur kerja tim: atasan memecah brief, bawahan mengerjakan, atasan memeriksa, sampai tuntas atau batas tercapai.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { Dihentikan } from './mesin.js';

export const MAKS_PUTARAN = 3;
const MAKS_BERSAMAAN = 3;
const LEWATI = new Set(['node_modules', '.git', '.venv', '__pycache__', 'dist', '.next', '_tim-ai']);

export class BatasTercapai extends Error {}

export function potretFolder(folder, maks = 20_000) {
  const peta = new Map();
  const antre = [''];
  while (antre.length && peta.size < maks) {
    const rel = antre.pop();
    let isi;
    try { isi = readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { continue; }
    for (const d of isi) {
      const p = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) { if (!LEWATI.has(d.name)) antre.push(p); continue; }
      if (!d.isFile()) continue;
      try { const s = statSync(path.join(folder, p)); peta.set(p, `${s.size}:${s.mtimeMs}`); } catch { /* terhapus saat dibaca */ }
    }
  }
  return peta;
}

export function bandingkan(lama, baru) {
  return {
    baru: [...baru.keys()].filter((k) => !lama.has(k)).sort(),
    ubah: [...baru.keys()].filter((k) => lama.has(k) && lama.get(k) !== baru.get(k)).sort(),
    hapus: [...lama.keys()].filter((k) => !baru.has(k)).sort(),
  };
}

function tulisPerubahan(p) {
  const satu = (judul, d) => (d.length ? `${judul}: ${d.slice(0, 40).join(', ')}${d.length > 40 ? ` (+${d.length - 40} lagi)` : ''}` : '');
  return [satu('dibuat', p.baru), satu('diubah', p.ubah), satu('dihapus', p.hapus)].filter(Boolean).join('; ') || 'tidak ada file yang berubah';
}

const potong = (s, n) => (s.length <= n ? s : `${s.slice(0, n)}\n[...dipotong, ${s.length - n} karakter lagi]`);

export function ambilJson(teks) {
  const calon = [...teks.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]).reverse();
  calon.push(teks.slice(teks.indexOf('{'), teks.lastIndexOf('}') + 1));
  for (const c of calon) {
    try { const o = JSON.parse(c); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch { /* coba calon berikutnya */ }
  }
  return null;
}

// Mengembalikan pesan kesalahan, atau null bila rencana sah.
export function periksaRencana(o, bawahan) {
  if (!o) return 'Jawaban bukan JSON yang sah.';
  if (o.selesai === true) return typeof o.laporan === 'string' && o.laporan.trim() ? null : 'Kolom "laporan" kosong.';
  if (!Array.isArray(o.tugas) || !o.tugas.length) return 'Isi "tugas" dengan minimal satu tugas, atau set "selesai": true.';
  if (o.tugas.length > 12) return 'Maksimal 12 tugas dalam satu putaran.';
  const sudah = new Set();
  for (const t of o.tugas) {
    if (!t?.id || !t.judul || !t.instruksi) return 'Setiap tugas wajib punya id, judul, dan instruksi.';
    if (sudah.has(t.id)) return `Id tugas ganda: ${t.id}.`;
    if (!bawahan.some((b) => b.id === t.ke)) return `Tugas ${t.id} ditujukan ke "${t.ke}", padahal pilihannya hanya: ${bawahan.map((b) => b.id).join(', ')}.`;
    for (const s of t.setelah || []) if (!sudah.has(s)) return `Tugas ${t.id} menunggu "${s}", yang tidak ada atau ditulis setelahnya.`;
    sudah.add(t.id);
  }
  return null;
}

export function bacaStatus(teks) {
  const semua = [...teks.matchAll(/^[\s*_#>`-]*STATUS\s*:\s*[*_`\s]*(SELESAI|TERHAMBAT)/gim)];
  return semua.at(-1)?.[1].toUpperCase() === 'SELESAI';
}

const daftar = (judul, s) => (s ? `${judul}\n${s.split('\n').filter((b) => b.trim()).map((b) => `- ${b.trim()}`).join('\n')}\n` : '');
const ARTI_AKSES = {
  baca: 'hanya membaca file. Kamu tidak bisa mengubah file.',
  perintah: 'membaca file dan menjalankan perintah (misalnya tes atau hitungan). Jangan mengubah file.',
  tulis: 'membaca, membuat, dan mengubah file di folder kerja, serta menjalankan perintah.',
};

function identitas(a, tim, akses, organisasi, dokumen) {
  const atasan = tim.find((x) => x.id === a.atasan);
  return `Kamu adalah "${a.nama}" dalam tim agen AI${organisasi?.nama ? ` "${organisasi.nama}"` : ''}. Tulis semua laporan dalam bahasa Indonesia yang ringkas.

${daftar('TUGAS POKOK', a.tugas)}
${daftar('BOLEH', a.boleh)}
${daftar('TIDAK BOLEH', a.tidakBoleh)}
${daftar('ACUAN CARA KERJA', a.acuan)}
${daftar('ATURAN BERSAMA SELURUH TIM', organisasi?.aturan)}
ATASAN: ${atasan ? atasan.nama : 'pemilik (manusia yang memberi brief)'}
HAK AKSES: ${ARTI_AKSES[akses]}
Folder kerja adalah direktori saat ini. Jangan menyentuh apa pun di luar folder itu. Jangan commit, push, atau deploy.
Tidak ada yang bisa menjawab pertanyaan selama kamu bekerja. Bila info kurang, ambil asumsi paling wajar dan tuliskan asumsinya.
${dokumen?.petunjuk(akses) || ''}`;
}

const FORMAT = `Jawab HANYA dengan satu objek JSON, tanpa teks lain.
Untuk memberi tugas:
{"selesai": false, "tugas": [{"id": "T1", "ke": "<id anggota>", "judul": "<singkat>", "instruksi": "<lengkap dan berdiri sendiri, penerima tidak melihat percakapan ini>", "kriteria": "<cara memastikan selesai>", "setelah": ["<id tugas yang harus selesai dulu>"]}]}
Untuk menutup pekerjaan:
{"selesai": true, "tuntas": <true hanya bila semua kriteria terpenuhi dan ada buktinya>, "laporan": "<laporan markdown untuk atasanmu: apa yang jadi, buktinya, dan apa yang belum>"}
Aturan: tugas tanpa ketergantungan bisa berjalan bersamaan. Tulis "setelah" bila sebuah tugas butuh hasil tugas lain. Pakai tugas sesedikit mungkin, dan libatkan hanya anggota yang perlu.`;

/**
 * @param run     catatan pekerjaan (diubah langsung): brief, folder, tim, mulaiDari, batasPanggilan, langkah[]
 * @param dokumen RuangDokumen, atau null bila dokumen tidak perlu disiapkan
 * @param panggil fungsi pemanggil mesin; diganti tiruan saat tes
 * @param berubah dipanggil setiap kali `run` berubah
 */
export async function jalankan(run, { panggil, signal, dokumen = null, berubah = () => {}, menit = 20 }) {
  const { tim } = run;
  const dalam = new AbortController();
  const teruskan = () => dalam.abort();
  signal?.addEventListener('abort', teruskan, { once: true });
  if (signal?.aborted) dalam.abort();
  const cari = (id) => tim.find((a) => a.id === id);
  const bawahan = (id) => tim.filter((a) => a.atasan === id);
  const folderAwal = potretFolder(run.folder);
  let jumlah = 0;

  // Penulis bergiliran supaya tidak saling menimpa file; pembaca boleh bersamaan.
  let giliran = Promise.resolve();
  const bergiliran = (f) => { const p = giliran.then(f); giliran = p.catch(() => {}); return p; };
  let aktif = 0;
  const tunggu = [];
  const terbatas = async (f) => {
    if (aktif >= MAKS_BERSAMAAN) await new Promise((ok) => tunggu.push(ok)); else aktif++;
    try { return await f(); } finally { const n = tunggu.shift(); if (n) n(); else aktif--; }
  };

  // Naskah yang gagal disusun tidak menghentikan tim; agen tetap bisa bekerja dengan file lain.
  async function dokumenAman(f) {
    try { await f(); run.dokumen = { jumlah: dokumen.daftar.length, gagal: dokumen.daftar.filter((d) => d.galat).map((d) => `${d.asal}: ${d.galat}`) }; } catch (e) {
      if (e instanceof Dihentikan) throw e;
      run.dokumen = { ...run.dokumen, galat: e.message };
    }
    berubah();
  }
  const segarkanDokumen = async (berkas) => { if (dokumen && berkas.length) await dokumenAman(() => dokumen.segarkan(berkas)); };

  async function langkah(agen, jenis, judul, akses, prompt) {
    if (dalam.signal.aborted) throw new Dihentikan('Dihentikan');
    if (jumlah >= run.batasPanggilan) throw new BatasTercapai(`Batas ${run.batasPanggilan} panggilan AI tercapai`);
    jumlah++;
    const l = { id: run.langkah.length + 1, agenId: agen.id, jenis, judul, status: 'berjalan', mulai: Date.now(), kegiatan: [] };
    run.langkah.push(l);
    berubah();
    const catat = (t) => { l.kegiatan.push({ w: Date.now(), t }); if (l.kegiatan.length > 200) l.kegiatan.shift(); berubah(); };
    try {
      const h = await panggil({ mesin: agen.mesin, model: agen.model, effort: agen.effort, akses, folder: run.folder, prompt, signal: dalam.signal, menit, catat });
      Object.assign(l, { status: 'selesai', hasil: h.teks, token: h.token });
      return { l, teks: h.teks };
    } catch (e) {
      Object.assign(l, { status: e instanceof Dihentikan ? 'dihentikan' : 'gagal', galat: e.message });
      throw e;
    } finally { l.selesai = Date.now(); berubah(); }
  }

  async function kerjakan(agen, tugas) {
    const susun = () => `${identitas(agen, tim, agen.akses, run.organisasi, dokumen)}
KONTEKS (brief asli dari pemilik):
${potong(run.brief, 6000)}

${tugas.instruksi === run.brief ? 'Kerjakan brief di atas secara langsung.' : `TUGASMU: ${tugas.judul}\n${tugas.instruksi}`}
${tugas.kriteria ? `\nKRITERIA SELESAI\n${tugas.kriteria}\n` : ''}${tugas.masukan ? `\nHASIL TUGAS SEBELUMNYA\n${tugas.masukan}\n` : ''}
Kerjakan yang diminta sampai tuntas, seringkas mungkin. Jangan menambah lembar, lampiran, atau bagian yang tidak diminta. Periksa hasilnya satu kali, perbaiki yang salah, lalu berhenti; jangan mengulang pemeriksaan yang sudah lolos.
Tulis laporan ringkas: apa yang dilakukan, bukti (perintah yang dijalankan dan keluarannya), dan yang belum beres.
Akhiri dengan satu baris tepat: "STATUS: SELESAI" bila kriteria terpenuhi, atau "STATUS: TERHAMBAT" bila tidak.`;
    const isi = async () => {
      const sebelum = agen.akses === 'baca' ? null : potretFolder(run.folder);
      const { l, teks } = await langkah(agen, 'kerja', tugas.judul, agen.akses, susun());
      const tuntas = bacaStatus(teks);
      if (!tuntas) l.status = 'terhambat';
      if (!sebelum) return { teks, tuntas };
      l.berkas = bandingkan(sebelum, potretFolder(run.folder));
      berubah();
      await segarkanDokumen([...l.berkas.baru, ...l.berkas.ubah]);
      return { tuntas, teks: `${teks}\n\n[Catatan sistem, bukan dari agen: file ${tulisPerubahan(l.berkas)}]` };
    };
    return agen.akses === 'baca' ? terbatas(isi) : bergiliran(isi);
  }

  async function kelola(agen, tugas) {
    const anak = bawahan(agen.id);
    const riwayat = [];
    const anggota = anak.map((b) => `- id "${b.id}": ${b.nama}. ${b.tugas.replace(/\n/g, ' ')} (${bawahan(b.id).length ? 'memimpin tim sendiri, beri tugas utuh' : `hak akses: ${b.akses}`})`).join('\n');
    for (let putaran = 1; ; putaran++) {
      const terakhir = putaran > MAKS_PUTARAN;
      const dasar = `${identitas(agen, tim, 'baca', run.organisasi, dokumen)}
KONTEKS (brief asli dari pemilik):
${potong(run.brief, 6000)}

${tugas.instruksi === run.brief ? 'Kamu penanggung jawab brief di atas.' : `TUGASMU: ${tugas.judul}\n${tugas.instruksi}`}
${tugas.kriteria ? `\nKRITERIA SELESAI\n${tugas.kriteria}\n` : ''}${tugas.masukan ? `\nHASIL TUGAS SEBELUMNYA\n${tugas.masukan}\n` : ''}
BAWAHAN LANGSUNG (hanya mereka yang bisa kamu beri tugas)
${anggota}
${riwayat.length ? `\nHASIL SEJAUH INI\n${riwayat.map((r, i) => potong(r, i === riwayat.length - 1 ? 40_000 : 8000)).join('\n\n')}\n` : ''}
${putaran === 1 ? 'Pecah pekerjaan ini menjadi tugas untuk bawahanmu.'
    : terakhir ? 'Kesempatan memberi tugas sudah habis. Tutup pekerjaan sekarang dengan "selesai": true dan laporkan keadaan sebenarnya.'
      : `Periksa hasil di atas terhadap kriteria; baca file di folder kerja bila perlu. Beri tugas perbaikan hanya untuk kesalahan yang mengubah angka, keselamatan, kewajiban pihak, atau kriteria selesai, dan hanya untuk bagian yang salah. Catatan kecil dan hal yang menunggu keputusan pemilik cukup ditulis di laporan. Bila cukup, tutup pekerjaan. Sisa kesempatan memberi tugas: ${MAKS_PUTARAN - putaran + 1} putaran.`}

${FORMAT}`;
      const judul = putaran === 1 ? `Menyusun tugas: ${tugas.judul}` : `Memeriksa hasil: ${tugas.judul}`;
      const jenis = putaran === 1 ? 'rencana' : 'periksa';
      const minta = async (p) => terbatas(() => langkah(agen, jenis, judul, 'baca', p));
      const nilai = (t) => {
        const o = ambilJson(t);
        return { o, salah: periksaRencana(o, anak) || (terakhir && !o.selesai ? 'Tidak boleh memberi tugas lagi, tutup pekerjaan.' : null) };
      };
      let r = await minta(dasar);
      let { o, salah } = nilai(r.teks);
      if (salah) {
        Object.assign(r.l, { status: 'gagal', galat: `Format jawaban ditolak: ${salah}` });
        r = await minta(`${dasar}\n\nJAWABANMU SEBELUMNYA DITOLAK: ${salah}\nJawaban itu:\n${potong(r.teks, 6000)}\n\nPerbaiki dan jawab lagi hanya dengan JSON.`);
        ({ o, salah } = nilai(r.teks));
        if (salah) {
          Object.assign(r.l, { status: 'gagal', galat: `Format jawaban ditolak: ${salah}` });
          throw new Error(`${agen.nama} tidak memberi rencana yang sah: ${salah}`);
        }
      }
      if (o.selesai) {
        r.l.hasil = o.laporan;
        if (o.tuntas !== true) r.l.status = 'terhambat';
        berubah();
        return { teks: o.laporan, tuntas: o.tuntas === true };
      }
      r.l.tugas = o.tugas.map((t) => ({ id: t.id, ke: t.ke, judul: t.judul, kriteria: t.kriteria || '', setelah: t.setelah || [] }));
      delete r.l.hasil;
      berubah();
      riwayat.push(`== Putaran ${putaran} ==\n${await bagikan(o.tugas)}`);
    }
  }

  async function bagikan(semua) {
    const janji = new Map();
    for (const t of semua) {
      janji.set(t.id, (async () => {
        const syarat = await Promise.all((t.setelah || []).map((s) => janji.get(s)));
        const macet = syarat.find((s) => !s.tuntas);
        if (macet) return { t, tuntas: false, teks: `Dilewati karena tugas ${macet.t.id} tidak tuntas.` };
        const masukan = syarat.map((s) => `[${s.t.id}] ${s.t.judul}\n${potong(s.teks, 8000)}`).join('\n\n');
        try {
          return { t, ...await serahkan(cari(t.ke), { ...t, masukan }) };
        } catch (e) {
          if (e instanceof Dihentikan || e instanceof BatasTercapai) throw e;
          return { t, tuntas: false, teks: `GAGAL DIJALANKAN: ${e.message}` };
        }
      })());
    }
    const hasil = await Promise.all(janji.values());
    return hasil.map((h) => `--- ${h.t.id} | ${h.t.judul} | ${cari(h.t.ke).nama} | ${h.tuntas ? 'SELESAI' : 'BELUM TUNTAS'}\nKriteria: ${h.t.kriteria || '-'}\n${potong(h.teks, 12_000)}`).join('\n\n');
  }

  const serahkan = (agen, tugas) => (bawahan(agen.id).length ? kelola(agen, tugas) : kerjakan(agen, tugas));

  try {
    if (dokumen) {
      run.kabar = 'Membaca dokumen di folder kerja';
      berubah();
      try { await dokumenAman(() => dokumen.buka()); } finally { delete run.kabar; }
    }
    const h = await serahkan(cari(run.mulaiDari), { judul: 'Brief pemilik', instruksi: run.brief });
    run.laporan = h.teks.replace(/\n*\[Catatan sistem, bukan dari agen:[^\]]*\]$/, '');
    run.status = h.tuntas ? 'selesai' : 'belum_tuntas';
  } catch (e) {
    run.status = e instanceof Dihentikan ? 'dihentikan' : e instanceof BatasTercapai ? 'belum_tuntas' : 'gagal';
    run.galat = e.message;
  } finally {
    dalam.abort();
    signal?.removeEventListener('abort', teruskan);
    await giliran;
    try { dokumen?.tutup(); } catch (e) { run.dokumen = { ...run.dokumen, galat: `Folder sementara belum terhapus: ${e.message}` }; }
    run.berkas = bandingkan(folderAwal, potretFolder(run.folder));
    run.selesai = Date.now();
    berubah();
  }
  return run;
}
