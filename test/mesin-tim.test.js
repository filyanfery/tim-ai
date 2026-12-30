import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bacaAliran, lingkunganBersih, susunPerintah } from '../mesin.js';
import { TIM_KONSTRUKSI, TIM_PERANGKAT_LUNAK } from '../bawaan.js';
import { GudangTim, periksaAgen } from '../tim.js';

const baca = (mesin, peristiwa, catat) => {
  const a = bacaAliran(mesin, catat);
  const s = peristiwa.map((e) => JSON.stringify(e)).join('\n');
  for (let i = 0; i < s.length; i += 7) a.tambah(s.slice(i, i + 7)); // potongan acak seperti aliran asli
  return a.tutup();
};

test('membaca keluaran ketiga mesin', () => {
  const giat = [];
  const c = baca('claude', [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a.js' } }] } },
    { type: 'result', subtype: 'success', is_error: false, result: 'siap', usage: { input_tokens: 2, output_tokens: 4 } }], (t) => giat.push(t));
  assert.equal(c.teks, 'siap'); assert.equal(c.token, 6); assert.deepEqual(giat, ['Membaca a.js']);
  assert.match(baca('claude', [{ type: 'result', subtype: 'success', is_error: true, result: 'usage limit' }]).galat, /limit/);
  const x = baca('codex', [
    { type: 'item.completed', item: { type: 'agent_message', text: 'sebentar' } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'siap' } },
    { type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 5 } }]);
  assert.equal(x.teks, 'siap'); assert.equal(x.token, 15);
  const o = baca('opencode', [
    { type: 'step_start' }, { type: 'text', part: { text: 'draf' } },
    { type: 'step_start' }, { type: 'text', part: { text: 'siap' } }, { type: 'step_finish', part: { tokens: { total: 9 } } }]);
  assert.equal(o.teks, 'siap'); assert.equal(o.token, 9);
});

test('hak akses diterjemahkan menjadi batasan mesin', () => {
  const p = (mesin, akses) => susunPerintah({ mesin, akses, model: 'm', effort: 'high', folder: 'C:\\x' });
  const alat = (a) => a.args[a.args.indexOf('--tools') + 1];
  assert.equal(alat(p('claude', 'baca')), 'Read,Glob,Grep');
  assert.doesNotMatch(alat(p('claude', 'perintah')), /Write|Edit/);
  assert.ok(p('claude', 'tulis').args.includes('PowerShell(git push *)'));
  assert.ok(p('codex', 'baca').args.includes('read-only'));
  assert.ok(p('codex', 'tulis').args.includes('workspace-write'));
  const oc = p('opencode', 'tulis').args;
  assert.equal(oc[oc.indexOf('--dir') + 1], 'C:\\x');
  const izin = (a) => JSON.parse(p('opencode', a).env.OPENCODE_CONFIG_CONTENT).permission;
  assert.equal(izin('baca').bash, 'deny'); assert.equal(izin('perintah').edit, 'deny');
  assert.equal(izin('tulis').bash['git push*'], 'deny');
});

test('variabel sesi agen lain dibuang', () => {
  assert.deepEqual(lingkunganBersih({ PATH: 'p', CLAUDECODE: '1', T3CODE_X: 'y', ELECTRON_RUN_AS_NODE: '1', CODEX_HOME: 'h' }), { PATH: 'p', CODEX_HOME: 'h' });
});

const folderBaru = () => mkdtempSync(path.join(tmpdir(), 'tim-'));

test('isian agen diperiksa dan tim tetap utuh', () => {
  for (const tim of [TIM_PERANGKAT_LUNAK, TIM_KONSTRUKSI]) {
    for (const a of tim) assert.deepEqual(periksaAgen(a, tim, a.id), a);
    assert.equal(tim.filter((a) => !a.atasan).length, 1);
  }
  const bowo = TIM_PERANGKAT_LUNAK.find((a) => a.id === 'bowo');
  assert.throws(() => periksaAgen({ ...bowo, atasan: 'bunga' }, TIM_PERANGKAT_LUNAK, 'bowo'), /bawahannya/);
  assert.throws(() => periksaAgen({ ...bowo, model: '--bahaya' }, TIM_PERANGKAT_LUNAK, 'bowo'), /model/);
  const f = path.join(folderBaru(), 'organisasi.json');
  const g = new GudangTim(f);
  g.pilihOrganisasi('perangkat-lunak');
  g.hapus('bowo');
  assert.equal(g.agen.find((a) => a.id === 'bunga').atasan, 'elon');
  const baru = g.tambah({ ...bowo, nama: 'Baru' });
  assert.equal(new GudangTim(f).agen.at(-1).id, baru.id);
});

test('tim versi lama ikut pindah tanpa mengubah berkas aslinya', () => {
  const d = folderBaru();
  const lama = path.join(d, 'tim.json');
  const isi = JSON.stringify([{ ...TIM_PERANGKAT_LUNAK[0], tugas: 'suntingan pemilik' }]);
  writeFileSync(lama, isi);
  const g = new GudangTim(path.join(d, 'organisasi.json'), lama);
  assert.equal(g.aktif.id, 'konstruksi');
  assert.equal(g.agen.length, TIM_KONSTRUKSI.length);
  g.pilihOrganisasi('perangkat-lunak');
  assert.equal(g.agen[0].tugas, 'suntingan pemilik');
  assert.equal(readFileSync(lama, 'utf8'), isi);
});

test('organisasi terpisah satu sama lain', () => {
  const f = path.join(folderBaru(), 'organisasi.json');
  const g = new GudangTim(f);
  g.buatOrganisasi({ nama: 'Gudang J', salin: 'konstruksi' });
  const id = g.aktif.id;
  g.hapus('k3');
  g.ubahOrganisasi(id, { nama: 'Gudang Blok J', aturan: 'satu\r\ndua' });
  assert.equal(new GudangTim(f).aktif.aturan, 'satu\ndua');
  g.pilihOrganisasi('konstruksi');
  assert.ok(g.agen.some((a) => a.id === 'k3'));
  assert.throws(() => g.buatOrganisasi({ nama: 'gudang blok j' }), /Sudah ada/);
  assert.throws(() => g.buatOrganisasi({ nama: ' ' }), /belum diisi/);
  assert.throws(() => g.buatOrganisasi({ nama: 'x', salin: 'hantu' }), /tidak ditemukan/);
  g.buatOrganisasi({ nama: 'Kosong' });
  assert.equal(g.agen.length, 1);
  for (const o of g.ringkas().daftar.slice(1)) g.hapusOrganisasi(o.id);
  assert.equal(g.aktif.id, 'konstruksi');
  assert.throws(() => g.hapusOrganisasi('konstruksi'), /minimal satu/);
});
