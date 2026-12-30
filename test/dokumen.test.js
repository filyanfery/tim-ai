// Memakai Python sungguhan di komputer ini; tes Excel juga memakai Microsoft Excel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bersihkanRuang, RuangDokumen, siapkanAlat } from '../dokumen.js';

const baru = () => mkdtempSync(path.join(tmpdir(), 'tim-dok-'));
const { siap, alat, sebab } = await siapkanAlat(baru());
assert.ok(siap, sebab);
const py = (folder, ...a) => execFileSync('python', [path.join(folder, '_tim-ai', 'dokumen.py'), ...a], { cwd: folder, encoding: 'utf8' });

test('dokumen dibuat agen, dihitung sistem, terbaca semua, lalu ruangnya bersih', async () => {
  const folder = baru();
  writeFileSync(path.join(folder, 'rusak.pdf'), 'bukan pdf');
  const d = new RuangDokumen({ folder, alat });
  await d.buka();
  assert.match(d.petunjuk('baca'), /rusak\.pdf: TIDAK TERBACA/);
  assert.doesNotMatch(d.petunjuk('baca'), /ALAT DOKUMEN/);
  assert.doesNotMatch(d.petunjuk('perintah'), /buat file jadinya/);
  writeFileSync(path.join(folder, '_tim-ai/kerja/a.md'), '# KAK Pagar\n\nLuas **72 m²**.\n\n1. satu\n2. dua\n\n| No | Harga |\n|--|--:|\n| 1 | 15.000 |\n');
  py(folder, 'word', '_tim-ai/kerja/a.md', 'kak.docx');
  py(folder, 'pdf', '_tim-ai/kerja/a.md', 'kak.pdf');
  // Ditulis lewat openpyxl, jadi rumusnya belum bernilai sampai sistem menghitungnya.
  execFileSync('python', ['-c', "import openpyxl;w=openpyxl.Workbook();s=w.active;s['A1']=6;s['A2']='=A1*7';s['A3']='=A1/0';s['A4']='=IF(A1=6,\"\",1)';w.save('rab.xlsx')"], { cwd: folder });
  await d.segarkan(['kak.docx', 'kak.pdf', 'rab.xlsx']);
  const naskah = (n) => readFileSync(path.join(folder, '_tim-ai/naskah', d.daftar.find((x) => x.asal === n).naskah), 'utf8');
  assert.match(naskah('kak.docx'), /# KAK Pagar[\s\S]*72 m²[\s\S]*- dua[\s\S]*\| 1 \| 15\.000 \|/);
  assert.match(naskah('kak.pdf'), /72 m²/);
  assert.match(naskah('rab.xlsx'), /SEL GALAT \(1\): Sheet!A3 #DIV\/0![\s\S]*42 \{=A1\*7\}/);
  assert.match(execFileSync('python', ['-c', "import openpyxl;print(openpyxl.load_workbook('rab.xlsx',data_only=True).active['A2'].value)"], { cwd: folder, encoding: 'utf8' }), /42/);
  assert.match(naskah('rab.xlsx'), /\(kosong\) \{=IF/);
  assert.doesNotMatch(naskah('rab.xlsx'), /belum dihitung/);
  for (const f of ['kak.docx', 'rab.xlsx']) assert.match(py(folder, 'lihat', f, `_tim-ai/kerja/${f}`), /halaman-1\.png/);
  d.tutup();
  assert.ok(!existsSync(path.join(folder, '_tim-ai')));
  assert.ok(existsSync(path.join(folder, 'kak.docx')));
});

test('gambar CAD memakai ukuran sebenarnya', async () => {
  const folder = baru();
  const d = new RuangDokumen({ folder, alat });
  await d.buka();
  writeFileSync(path.join(folder, '_tim-ai/kerja/g.py'), 'import sys; sys.path.insert(0, "_tim-ai")\nfrom dokumen import gambar_baru, ukur, tulis\nd, m = gambar_baru(100, [("DINDING", 7, 0.35)])\nm.add_lwpolyline([(0,0),(6000,0),(6000,4000),(0,4000)], close=True, dxfattribs={"layer": "DINDING"})\nukur(d, (0,0), (6000,0), -800)\ntulis(d, "POS JAGA", (3000,2000), 5)\nd.saveas("pos.dxf")\n');
  execFileSync('python', ['_tim-ai/kerja/g.py'], { cwd: folder });
  const t = py(folder, 'baca', 'pos.dxf');
  assert.match(t, /DIMENSI \| 6000 \| 6000 \| 1/); assert.match(t, /24000000 \| DINDING/); assert.match(t, /POS JAGA/);
  assert.match(py(folder, 'lihat', 'pos.dxf', '_tim-ai/kerja/lihat'), /\.png/);
  d.tutup();
});

test('folder _tim-ai milik orang lain tidak disentuh', async () => {
  const folder = baru();
  mkdirSync(path.join(folder, '_tim-ai'));
  writeFileSync(path.join(folder, '_tim-ai', 'penting.txt'), 'x');
  await assert.rejects(new RuangDokumen({ folder, alat }).buka(), /bukan buatan/);
  bersihkanRuang(folder);
  assert.ok(existsSync(path.join(folder, '_tim-ai', 'penting.txt')));
});
