import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ambilJson, bacaStatus, jalankan, periksaRencana } from '../orkestra.js';
import { Dihentikan } from '../mesin.js';

const agen = (id, atasan, akses = 'baca') => ({ id, nama: id.toUpperCase(), atasan, akses, mesin: 'claude', model: id, effort: '', tugas: 'kerja', boleh: '', tidakBoleh: '', acuan: '' });
const TIM = [agen('bos', null), agen('kode', 'bos', 'tulis'), agen('kode2', 'bos', 'tulis'), agen('uji', 'bos', 'perintah')];
const buat = (o = {}) => ({ brief: 'buat sesuatu', folder: mkdtempSync(path.join(tmpdir(), 'tim-')), tim: TIM, mulaiDari: 'bos', batasPanggilan: 30, langkah: [], ...o });
const rencana = (...tugas) => ({ teks: JSON.stringify({ selesai: false, tugas: tugas.map(([id, ke, setelah = []]) => ({ id, ke, judul: id, instruksi: `lakukan ${id}`, setelah })) }) });
const tutup = (tuntas = true) => ({ teks: JSON.stringify({ selesai: true, tuntas, laporan: 'beres' }) });
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

test('atasan membagi, bawahan mengerjakan berurutan, atasan menutup', async () => {
  const urut = [];
  const run = await jalankan(buat(), { panggil: async (o) => {
    urut.push(o.model);
    if (o.model === 'bos') return urut.length === 1 ? rencana(['T1', 'kode'], ['T2', 'uji', ['T1']]) : tutup();
    if (o.model === 'kode') { writeFileSync(path.join(o.folder, 'a.txt'), 'x'); return { teks: 'jadi\nSTATUS: SELESAI' }; }
    assert.match(o.prompt, /HASIL TUGAS SEBELUMNYA[\s\S]*dibuat: a\.txt/);
    return { teks: '**STATUS: SELESAI**' };
  } });
  assert.deepEqual(urut, ['bos', 'kode', 'uji', 'bos']);
  assert.equal(run.status, 'selesai');
  assert.deepEqual(run.berkas.baru, ['a.txt']);
});

test('atasan selalu hanya baca walau hak aksesnya tulis', async () => {
  const akses = [];
  const tim = TIM.map((a) => (a.id === 'bos' ? { ...a, akses: 'tulis' } : a));
  await jalankan(buat({ tim }), { panggil: async (o) => { akses.push(o.akses); return tutup(); } });
  assert.deepEqual(akses, ['baca']);
});

test('dua penulis tidak pernah bekerja bersamaan', async () => {
  let aktif = 0, puncak = 0, n = 0;
  await jalankan(buat(), { panggil: async (o) => {
    if (o.model === 'bos') return n++ ? tutup() : rencana(['T1', 'kode'], ['T2', 'kode2']);
    puncak = Math.max(puncak, ++aktif); await tidur(20); aktif--;
    return { teks: 'STATUS: SELESAI' };
  } });
  assert.equal(puncak, 1);
});

test('tugas gagal dilaporkan ke atasan dan tugas lanjutannya dilewati', async () => {
  let n = 0;
  const run = await jalankan(buat(), { panggil: async (o) => {
    if (o.model === 'kode') throw new Error('kuota habis');
    assert.notEqual(o.model, 'uji');
    if (n++ === 0) return rencana(['T1', 'kode'], ['T2', 'uji', ['T1']]);
    assert.match(o.prompt, /GAGAL DIJALANKAN: kuota habis/);
    assert.match(o.prompt, /Dilewati karena tugas T1/);
    return tutup(false);
  } });
  assert.equal(run.status, 'belum_tuntas');
});

test('rencana salah format diberi satu kesempatan perbaikan', async () => {
  const jawab = [{ teks: 'oke bos' }, tutup()];
  const run = await jalankan(buat(), { panggil: async () => jawab.shift() });
  assert.equal(run.status, 'selesai');
  assert.equal(run.langkah[0].status, 'gagal');
  const gagal = await jalankan(buat(), { panggil: async () => ({ teks: 'tidak mau' }) });
  assert.equal(gagal.status, 'gagal');
  assert.equal(gagal.langkah.length, 2);
});

test('berhenti di batas putaran dan batas panggilan', async () => {
  let kerja = 0;
  const selaluTugas = async (o) => (o.model === 'bos' ? rencana(['T1', 'kode']) : (kerja++, { teks: 'STATUS: SELESAI' }));
  const a = await jalankan(buat(), { panggil: selaluTugas });
  assert.equal(kerja, 3);
  assert.equal(a.status, 'gagal');
  const b = await jalankan(buat({ batasPanggilan: 2 }), { panggil: selaluTugas });
  assert.equal(b.langkah.length, 2);
  assert.equal(b.status, 'belum_tuntas');
  assert.match(b.galat, /Batas 2/);
});

test('tombol henti memutus pekerjaan', async () => {
  const k = new AbortController();
  const janji = jalankan(buat({ mulaiDari: 'kode' }), { signal: k.signal, panggil: (o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Dihentikan('Dihentikan')))) });
  setTimeout(() => k.abort(), 10);
  const run = await janji;
  assert.equal(run.status, 'dihentikan');
  assert.equal(run.langkah[0].status, 'dihentikan');
});

test('pekerja tanpa baris STATUS tidak dianggap tuntas', async () => {
  const run = await jalankan(buat({ mulaiDari: 'kode' }), { panggil: async () => ({ teks: 'sudah kok' }) });
  assert.equal(run.status, 'belum_tuntas');
  assert.equal(bacaStatus('STATUS: SELESAI\nternyata\nSTATUS: TERHAMBAT'), false);
});

test('pembacaan JSON dan pemeriksaan rencana', () => {
  assert.deepEqual(ambilJson('halo\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(ambilJson('ini {"a":{"b":2}} ya'), { a: { b: 2 } });
  assert.equal(ambilJson('kosong'), null);
  const t = (x) => ({ tugas: [{ id: 'T1', ke: 'kode', judul: 'j', instruksi: 'i', ...x }] });
  assert.equal(periksaRencana(t({}), TIM), null);
  assert.match(periksaRencana(t({ ke: 'hantu' }), TIM), /hantu/);
  assert.match(periksaRencana(t({ setelah: ['T9'] }), TIM), /T9/);
});

test('dokumen disiapkan sebelum mulai, diperbarui setelah penulis, dan dibereskan di akhir', async () => {
  const urut = [];
  const dokumen = {
    daftar: [{ asal: 'rab.xlsx' }, { asal: 'rusak.pdf', galat: 'terkunci' }],
    async buka() { urut.push('buka'); }, async segarkan(b) { urut.push(`segarkan ${b}`); }, tutup() { urut.push('tutup'); }, petunjuk: (akses) => `PETUNJUK-${akses}`,
  };
  let n = 0;
  const run = await jalankan(buat({ organisasi: { nama: 'Proyek X', aturan: 'jangan mengarang' } }), { dokumen, panggil: async (o) => {
    assert.match(o.prompt, /"Proyek X"/); assert.match(o.prompt, /- jangan mengarang/);
    assert.ok(o.prompt.includes(`PETUNJUK-${o.akses}`));
    urut.push(o.model);
    if (o.model === 'bos') return n++ ? tutup() : rencana(['T1', 'kode']);
    writeFileSync(path.join(o.folder, 'hasil.xlsx'), 'x');
    return { teks: 'STATUS: SELESAI' };
  } });
  assert.deepEqual(urut, ['buka', 'bos', 'kode', 'segarkan hasil.xlsx', 'bos', 'tutup']);
  assert.deepEqual(run.dokumen, { jumlah: 2, gagal: ['rusak.pdf: terkunci'] });
  assert.equal(run.kabar, undefined);
});

test('dokumen yang gagal disiapkan tidak menghentikan tim', async () => {
  const dokumen = { daftar: [], async buka() { throw new Error('python rusak'); }, tutup() {}, petunjuk: () => '' };
  const run = await jalankan(buat({ mulaiDari: 'uji' }), { dokumen, panggil: async () => ({ teks: 'STATUS: SELESAI' }) });
  assert.equal(run.status, 'selesai');
  assert.match(run.dokumen.galat, /python rusak/);
});
