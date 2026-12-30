const $ = (s) => document.querySelector(s);
const sisi = $('#sisi');
const utama = $('#utama');

// Semua isi dari agen dimasukkan sebagai teks, tidak pernah sebagai HTML.
function el(nama, sifat = {}, ...anak) {
  const e = document.createElement(nama);
  for (const [k, v] of Object.entries(sifat)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'nilai') e.value = v;
    else if (k === 'gaya') for (const [p, n] of Object.entries(v)) e.style.setProperty(p, n);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...anak.flat().filter((a) => a !== null && a !== undefined && a !== false));
  return e;
}

async function api(cara, alamat, isi) {
  let r;
  try {
    r = await fetch(`/api/${alamat}`, { method: cara, headers: cara === 'GET' ? {} : { 'content-type': 'application/json' }, body: isi === undefined ? undefined : JSON.stringify(isi) });
  } catch { throw new Error('Aplikasi tidak menyala. Tutup lalu buka lagi Tim AI'); }
  const j = await r.json();
  if (!r.ok) throw new Error(j.galat);
  return j;
}

let jamKabar;
function kabari(t, salah = false) {
  const k = $('#kabar');
  k.textContent = t;
  k.className = salah ? 'tampil salah' : 'tampil';
  clearTimeout(jamKabar);
  jamKabar = setTimeout(() => { k.className = ''; }, salah ? 7000 : 3000);
}
const coba = (f) => async (...a) => { try { return await f(...a); } catch (e) { kabari(e.message, true); } };

let tim = [];
let mesin = null;
let organisasi = { aktif: null, daftar: [] };
let alat = { siap: true, jenis: [] };
let hal = 'jalan';
let pilih = null;      // id agen yang diatur, 'baru', atau halaman tim: '@atur' / '@baru'
let kotor = false;     // ada isian yang belum disimpan
let idJalan = null;    // pekerjaan yang sedang dilihat
let jamPantau;

const WARNA = ['#c8661a', '#1b75bf', '#8450cf', '#1d8a4b', '#c93f68', '#6b8216', '#14858f', '#a3552f', '#5564c4'];
const muka = (a, semua) => {
  const [awal, jabatan] = a.nama.split(' - ');
  const inisial = jabatan ? awal[0] : awal.split(/\s+/).map((k) => k[0]).join('').slice(0, 2);
  return el('span', { class: 'muka', 'aria-hidden': 'true', gaya: { background: WARNA[Math.max(0, semua.findIndex((x) => x.id === a.id)) % WARNA.length] } }, inisial.toUpperCase());
};
const namaModel = (a) => {
  const m = a.model.replace(/^claude-(\w+)-(\d+)-(\d+)$/, (_, n, x, y) => `${n[0].toUpperCase()}${n.slice(1)} ${x}.${y}`).replace(/^gpt-/, 'GPT-').replace(/^[\w.-]+\//, '');
  return a.effort ? `${m} · ${a.effort}` : m;
};

function pohon(semua) {
  const hasil = [];
  const turun = (atasan, dalam) => semua.filter((a) => a.atasan === atasan).forEach((a) => { hasil.push([a, dalam]); turun(a.id, dalam + 1); });
  turun(null, 0);
  return hasil;
}

// Di layar sempit isi berada di bawah daftar, jadi gulir ke sana.
const keIsi = () => { utama.focus({ preventScroll: true }); scrollTo(0, matchMedia('(max-width: 760px)').matches ? utama.offsetTop : 0); };

const bolehTinggalkan = () => {
  if (!kotor) return true;
  kabari('Perubahan belum disimpan. Simpan atau batalkan dulu', true);
  return false;
};

const timAktif = () => organisasi.daftar.find((o) => o.id === organisasi.aktif);
async function pakaiOrganisasi(baru) {
  organisasi = baru;
  tim = await api('GET', 'tim');
  pilih = null; kotor = false;
  tampil();
}
function gambarNav() {
  const s = pilihan(organisasi.daftar.map((o) => [o.id, o.nama]), organisasi.aktif);
  s.setAttribute('aria-label', 'Tim yang dipakai');
  s.addEventListener('change', coba(async () => {
    const id = s.value;
    s.value = organisasi.aktif; // kembali dulu; berganti hanya bila server menerima
    if (bolehTinggalkan()) await pakaiOrganisasi(await api('POST', `organisasi/${id}/aktif`, {}));
  }));
  $('#organisasi').replaceChildren(s);
  document.querySelectorAll('nav button').forEach((b) => (b.dataset.hal === hal ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
}
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  if (!bolehTinggalkan()) return;
  hal = b.dataset.hal;
  if (hal === 'jalan') idJalan = null;
  tampil();
}));

function tampil() {
  clearTimeout(jamPantau);
  gambarNav();
  if (hal === 'tim') halamanTim(); else halamanJalan();
}

// ---------- Atur tim ----------
function sisiTim() {
  sisi.replaceChildren(
    ...pohon(tim).map(([a, d]) => el('button', { type: 'button', class: 'baris', title: a.nama, 'aria-current': a.id === pilih && 'true', gaya: { '--dalam': d },
      onclick: () => { if (a.id !== pilih && bolehTinggalkan()) { pilih = a.id; halamanTim(); keIsi(); } } },
    muka(a, tim), el('span', {}, el('b', {}, a.nama), el('small', {}, namaModel(a))))),
    el('div', { class: 'kaki-sisi' }, [['+ Agen', 'baru'], ['Aturan tim', '@atur'], ['+ Tim', '@baru']].map(([t, ke]) =>
      el('button', { type: 'button', class: 'tombol', 'aria-current': pilih === ke && 'true', onclick: () => { if (pilih !== ke && bolehTinggalkan()) { pilih = ke; halamanTim(); keIsi(); } } }, t))),
  );
}

const kolom = (label, isian, ket) => {
  isian.id ||= `k-${label.toLowerCase().replace(/\W+/g, '-')}`;
  return el('div', { class: 'kolom' }, el('label', { for: isian.id }, label), isian, ket && (ket instanceof Node ? ket : el('p', { class: 'ket' }, ket)));
};
const pilihan = (daftar, nilai) => {
  const s = el('select', {}, daftar.map(([v, t]) => el('option', { value: v }, t)));
  s.value = nilai ?? '';
  return s;
};

// Nama dan aturan bersama untuk tim yang aktif, atau pembuatan tim baru.
function halamanOrganisasi() {
  const baru = pilih === '@baru';
  const o = timAktif();
  sisiTim();
  kotor = false;
  const nama = el('input', { nilai: baru ? '' : o.nama, maxlength: 80, placeholder: 'Misalnya: Proyek Gudang Blok J' });
  const aturan = el('textarea', { rows: 6, nilai: baru ? '' : o.aturan, placeholder: 'Satu aturan per baris' });
  const salin = pilihan([...organisasi.daftar.map((x) => [x.id, `Salinan ${x.nama} (${x.jumlah} agen)`]), ['', 'Kosong, satu pimpinan saja']], organisasi.aktif);
  const tBatal = el('button', { type: 'button', class: 'tombol', onclick: () => { kotor = false; if (baru) pilih = null; halamanTim(); } }, 'Batalkan');
  tBatal.hidden = !baru;
  const tHapus = el('button', { type: 'button', class: 'tombol hapus', onclick: coba(async () => {
    if (!tHapus.dataset.yakin) { tHapus.dataset.yakin = '1'; tHapus.textContent = `Yakin hapus tim ini dan ${o.jumlah} agennya?`; return; }
    await pakaiOrganisasi(await api('DELETE', `organisasi/${o.id}`, {}));
    kabari('Tim dihapus');
  }) }, 'Hapus tim');
  utama.replaceChildren(
    el('h2', {}, baru ? 'Tim baru' : 'Aturan tim'),
    el('p', { class: 'ket' }, baru ? 'Setiap tim punya susunan agen dan aturannya sendiri. Riwayat pekerjaan tetap jadi satu.' : 'Berlaku untuk semua agen di tim ini.'),
    el('form', { oninput: () => { kotor = true; tBatal.hidden = false; }, onsubmit: coba(async (e) => {
      e.preventDefault();
      if (baru) { await pakaiOrganisasi(await api('POST', 'organisasi', { nama: nama.value, salin: salin.value || null })); kabari('Tim dibuat'); return; }
      organisasi = await api('PUT', `organisasi/${o.id}`, { nama: nama.value, aturan: aturan.value });
      kotor = false; tampil(); kabari('Tersimpan');
    }) },
    kolom('Nama tim', nama),
    baru ? kolom('Mulai dari', salin, 'Aturan tim ikut tersalin. Sesudah dibuat, isinya bebas diubah.') : kolom('Aturan bersama', aturan, 'Dibaca setiap agen sebelum bekerja, selain uraian jabatannya sendiri.'),
    el('div', { class: 'aksi simpan' }, el('button', { type: 'submit', class: 'tombol utama' }, baru ? 'Buat tim' : 'Simpan'), tBatal, !baru && organisasi.daftar.length > 1 && tHapus)));
}

function halamanTim() {
  if (pilih === '@atur' || pilih === '@baru') return halamanOrganisasi();
  if (pilih !== 'baru' && !tim.some((a) => a.id === pilih)) pilih = pohon(tim)[0][0].id;
  sisiTim();
  const baru = pilih === 'baru';
  const a = baru ? { nama: '', tugas: '', boleh: '', tidakBoleh: 'Mengarang data atau angka yang tidak ada sumbernya', acuan: '', atasan: pohon(tim)[0][0].id, mesin: 'claude', model: 'claude-sonnet-5-6', effort: 'high', akses: 'baca' }
    : tim.find((x) => x.id === pilih);
  kotor = false;

  const area = (v, contoh) => el('textarea', { rows: 3, nilai: v, placeholder: contoh });
  const f = {
    nama: el('input', { nilai: a.nama, placeholder: 'Misalnya: Estimator Mekanikal Elektrikal', maxlength: 120 }),
    tugas: area(a.tugas, 'Satu tugas per baris'), boleh: area(a.boleh, 'Satu butir per baris'),
    tidakBoleh: area(a.tidakBoleh, 'Satu butir per baris'), acuan: area(a.acuan, 'Buku, standar, atau panduan. Boleh kosong'),
  };
  const dibawah = new Set([pilih]);
  for (const [x] of pohon(tim)) if (dibawah.has(x.atasan)) dibawah.add(x.id);
  f.atasan = pilihan([['', 'Pemilik (kamu)'], ...pohon(tim).filter(([x]) => !dibawah.has(x.id)).map(([x]) => [x.id, x.nama])], a.atasan);
  f.mesin = pilihan(Object.entries(mesin).map(([k, m]) => [k, m.nama + (m.terpasang ? '' : ' (tidak terpasang)')]), a.mesin);
  f.model = el('input', { nilai: a.model, list: 'daftar-model', autocomplete: 'off', spellcheck: 'false' });
  const daftarModel = el('datalist', { id: 'daftar-model' });
  f.effort = el('select');
  f.akses = pilihan([['baca', 'Hanya membaca'], ['perintah', 'Membaca dan menjalankan perintah'], ['tulis', 'Membaca, menulis, menjalankan perintah']], a.akses);
  const ketModel = el('p', { class: 'ket' });
  const ketAkses = el('p', { class: 'ket' });
  const punyaBawahan = tim.some((x) => x.atasan === pilih);

  const segarkan = (effort) => {
    const m = mesin[f.mesin.value];
    daftarModel.replaceChildren(...m.model.map((v) => el('option', { value: v })));
    f.effort.replaceChildren(...['', ...m.effort].map((v) => el('option', { value: v }, v || 'bawaan model')));
    f.effort.value = m.effort.includes(effort) ? effort : '';
    keterangan();
  };
  const keterangan = () => {
    const gratis = f.mesin.value === 'opencode' && /free|pickle/.test(f.model.value);
    ketModel.className = gratis ? 'ket peringatan' : 'ket';
    ketModel.textContent = gratis ? 'Model gratis: sebagian penyedia menyimpan isi tugas untuk melatih model. Jangan dipakai untuk dokumen kantor.' : 'Pilih dari daftar atau ketik nama model.';
    ketAkses.textContent = punyaBawahan ? 'Agen yang punya bawahan selalu hanya membaca, apa pun pilihannya di sini.'
      : f.akses.value === 'perintah' && f.mesin.value === 'codex' ? 'Codex tidak bisa memisahkan izin ini: ia tetap bisa menulis di folder kerja.'
        : 'Ini yang benar-benar membatasi agen. Commit dan push selalu ditutup.';
  };
  f.mesin.addEventListener('change', () => { f.model.value = mesin[f.mesin.value].model[0] || ''; segarkan(f.effort.value); });
  f.model.addEventListener('input', keterangan);
  f.akses.addEventListener('change', keterangan);

  const minta = el('textarea', { rows: 2, placeholder: 'Mau agen apa? Misalnya: ahli mekanikal elektrikal yang teliti soal beban listrik', id: 'k-minta' });
  const tDraf = el('button', { type: 'button', class: 'tombol', onclick: coba(async () => {
    tDraf.disabled = true; tDraf.textContent = 'Menyusun…';
    try {
      const d = await api('POST', 'susun', { permintaan: minta.value });
      if (!tDraf.isConnected) return; // pengguna sudah pindah ke agen lain
      for (const k of ['nama', 'tugas', 'boleh', 'tidakBoleh', 'acuan', 'akses']) f[k].value = d[k];
      ubahKotor(); keterangan(); kabari('Draf terisi. Periksa, lalu simpan');
    } finally { tDraf.disabled = false; tDraf.textContent = 'Buat draf'; }
  }) }, 'Buat draf');

  const tSimpan = el('button', { type: 'submit', class: 'tombol utama' }, baru ? 'Tambah agen' : 'Simpan');
  const tBatal = el('button', { type: 'button', class: 'tombol', onclick: () => { kotor = false; if (baru) pilih = null; halamanTim(); } }, 'Batalkan');
  const tHapus = el('button', { type: 'button', class: 'tombol hapus', onclick: coba(async () => {
    if (!tHapus.dataset.yakin) {
      tHapus.dataset.yakin = '1';
      tHapus.textContent = punyaBawahan ? 'Yakin hapus? Bawahannya naik ke atasannya' : 'Yakin hapus?';
      return;
    }
    tim = await api('DELETE', `tim/${pilih}`, {});
    pilih = null; kotor = false; halamanTim(); kabari('Agen dihapus');
  }) }, 'Hapus agen');
  const ubahKotor = () => { kotor = true; tBatal.hidden = false; };
  tBatal.hidden = !baru;

  const form = el('form', { oninput: ubahKotor, onsubmit: coba(async (e) => {
    e.preventDefault();
    const isi = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value]));
    const h = baru ? await api('POST', 'tim', isi) : await api('PUT', `tim/${pilih}`, isi);
    tim = await api('GET', 'tim');
    pilih = h.id; kotor = false; halamanTim(); kabari('Tersimpan');
  }) },
  kolom('Nama / jabatan', f.nama), kolom('Tugas pokok', f.tugas), kolom('Boleh', f.boleh), kolom('Tidak boleh', f.tidakBoleh),
  kolom('Acuan', f.acuan, 'Semua kolom di atas adalah instruksi yang dibaca agen.'),
  kolom('Atasan', f.atasan),
  el('div', { class: 'jajar' }, kolom('Mesin', f.mesin), kolom('Model', f.model, ketModel), kolom('Effort', f.effort)), daftarModel,
  kolom('Hak akses', f.akses, ketAkses),
  el('div', { class: 'aksi simpan' }, tSimpan, tBatal, !baru && tHapus));

  utama.replaceChildren(
    el('h2', {}, baru ? 'Agen baru' : a.nama),
    el('p', { class: 'ket' }, 'Perubahan berlaku saat tim dijalankan lagi.'),
    el('div', { class: 'kolom susun' }, el('label', { for: 'k-minta' }, 'Susun dengan AI'), minta,
      el('div', { class: 'aksi' }, tDraf, el('span', { class: 'ket' }, 'Mengisi kolom di bawah. Belum disimpan.'))),
    form);
  segarkan(a.effort);
}

// ---------- Beri tugas ----------
const STATUS = { berjalan: 'Berjalan', selesai: 'Selesai', terhambat: 'Belum tuntas', belum_tuntas: 'Belum tuntas', gagal: 'Gagal', dihentikan: 'Dihentikan', terputus: 'Terputus' };
const status = (s) => el('span', { class: `status ${s}` }, STATUS[s] || s);
const lama = (dari, sampai) => { const d = Math.max(0, Math.round(((sampai || Date.now()) - dari) / 1000)); return d < 60 ? `${d} dtk` : `${Math.floor(d / 60)} mnt ${d % 60} dtk`; };
const tanggal = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function sisiJalan() {
  const daftar = await api('GET', 'jalan');
  if (hal !== 'jalan') return daftar;
  const gulir = sisi.querySelector('.riwayat')?.scrollTop || 0;
  sisi.replaceChildren(
    el('p', { class: 'sub' }, daftar.length ? 'Riwayat' : 'Belum ada tugas.'),
    el('div', { class: 'riwayat' }, daftar.map((r) => el('button', { type: 'button', class: 'baris', title: r.brief, 'aria-current': r.id === idJalan && 'true', onclick: () => { idJalan = r.id; tampil(); keIsi(); } },
      el('span', {}, el('b', {}, r.brief), el('small', {}, status(r.status), ` · ${tanggal(r.dibuat)}`))))));
  sisi.querySelector('.riwayat').scrollTop = gulir;
  return daftar;
}

function kolomFolder(isian, ket) {
  const k = kolom('Folder kerja', isian, ket);
  if (!window.desktop) return k;
  const tombol = el('button', { type: 'button', class: 'tombol', onclick: coba(async () => { isian.value = await window.desktop.pilihFolder() || isian.value; }) }, 'Pilih folder');
  const baris = el('div', { class: 'isian-tombol' });
  isian.replaceWith(baris);
  baris.append(isian, tombol);
  return k;
}

const halamanJalan = coba(async () => {
  if (idJalan) { utama.replaceChildren(); return pantau(); }
  const brief = el('textarea', { rows: 6, placeholder: 'Tulis hasil yang kamu mau, untuk siapa, dan kapan dianggap selesai.' });
  const folder = el('input', { placeholder: 'Kosongkan untuk membuat folder baru', spellcheck: 'false' });
  let lampiran = [];
  const daftarLampiran = el('ul', { class: 'lampiran' });
  const gambarLampiran = () => daftarLampiran.replaceChildren(...lampiran.map((f) => el('li', {}, el('span', { title: f }, f.split(/[\\/]/).pop()),
    el('button', { type: 'button', 'aria-label': `Lepas ${f.split(/[\\/]/).pop()}`, onclick: () => { lampiran = lampiran.filter((x) => x !== f); gambarLampiran(); } }, 'Lepas'))));
  const tLampir = el('button', { type: 'button', class: 'tombol', id: 'k-lampiran', onclick: coba(async () => {
    lampiran = [...new Set([...lampiran, ...await window.desktop.pilihBerkas(alat.jenis)])]; gambarLampiran();
  }) }, 'Pilih berkas');
  const penerima = pilihan(pohon(tim).map(([a, d]) => [a.id, `${'\u2003'.repeat(d)}${a.nama}`]), pohon(tim)[0][0].id);
  const batas = el('input', { type: 'number', min: 1, max: 100, nilai: 30 });
  const tJalan = el('button', { type: 'submit', class: 'tombol utama' }, 'Jalankan tim');
  utama.replaceChildren(el('h2', {}, 'Beri tugas'), el('p', { class: 'ket' }, `Dikerjakan oleh ${timAktif().nama}. Penerima brief membagi pekerjaan ke bawahannya, lalu memeriksa hasilnya.`),
    el('form', { onsubmit: coba(async (e) => {
      e.preventDefault();
      tJalan.disabled = true;
      try {
        idJalan = (await api('POST', 'jalan', { brief: brief.value, folder: folder.value, mulaiDari: penerima.value, batasPanggilan: batas.value, lampiran })).id;
        tampil();
      } finally { tJalan.disabled = false; }
    }) },
    kolom('Brief', brief),
    window.desktop?.pilihBerkas && el('div', { class: 'kolom' }, el('label', { for: 'k-lampiran' }, 'Lampiran'), daftarLampiran, tLampir,
      el('p', { class: alat.siap ? 'ket' : 'ket peringatan' }, alat.siap ? 'Word, Excel, PDF, PowerPoint, gambar CAD, atau foto. Disalin ke folder kerja, file aslinya tidak disentuh.'
        : `Dokumen Word, Excel, PDF, dan CAD belum bisa dibaca: ${alat.sebab}.`)),
    kolomFolder(folder, 'Semua dokumen di folder ini ikut dibaca. Agen berhak tulis bisa mengubah isinya, jadi untuk proyek penting pakai salinannya.'),
    el('div', { class: 'jajar' }, kolom('Penerima brief', penerima, 'Pilih anggota di bawah untuk tugas kecil, supaya lebih cepat dan hemat.'),
      kolom('Batas panggilan AI', batas, 'Tim berhenti bila batas ini tercapai.')),
    el('div', { class: 'aksi' }, tJalan)));
  await sisiJalan();
});

const terbuka = new Map(); // langkah yang dibuka atau ditutup pengguna
async function pantau() {
  const id = idJalan;
  let r;
  try { [r] = await Promise.all([api('GET', `jalan/${id}`), sisiJalan()]); } catch (e) {
    if (hal === 'jalan' && idJalan === id) { kabari(e.message, true); jamPantau = setTimeout(pantau, 5000); }
    return;
  }
  if (hal !== 'jalan' || idJalan !== id) return;
  const seleksi = getSelection();
  if (!(seleksi.toString() && utama.contains(seleksi.anchorNode))) gambarJalan(r); // jangan ganggu teks yang sedang disalin
  if (r.status === 'berjalan') jamPantau = setTimeout(pantau, 1500);
}

function gambarJalan(r) {
  const cari = (id) => r.tim.find((a) => a.id === id) || { id, nama: id };
  const jalan = r.status === 'berjalan';
  const gulir = [...utama.querySelectorAll('.kegiatan')].map((k) => [k.dataset.id, k.scrollTop, k.scrollTop + k.clientHeight >= k.scrollHeight - 5]);
  const fokus = document.activeElement?.dataset?.fokus;
  const token = r.langkah.reduce((n, l) => n + (l.token || 0), 0);

  const berkas = r.berkas && [['Dibuat', r.berkas.baru], ['Diubah', r.berkas.ubah], ['Dihapus', r.berkas.hapus]].filter(([, d]) => d.length);
  const langkah = r.langkah.map((l) => {
    const a = cari(l.agenId);
    const kunci = `${r.id}-${l.id}`;
    const akhir = l.kegiatan.at(-1)?.t;
    return el('li', {}, el('details', { open: terbuka.get(kunci) ?? false, ontoggle: (e) => { if (e.target.isConnected) terbuka.set(kunci, e.target.open); } },
      el('summary', { 'data-fokus': kunci }, muka(a, r.tim),
        el('div', {}, el('b', {}, l.judul), el('small', {}, `${a.nama} · ${lama(l.mulai, l.selesai)}${l.status === 'berjalan' && akhir ? ` · ${akhir}` : ''}`)), status(l.status)),
      el('div', { class: 'isi' },
        l.galat && el('p', { class: 'peringatan' }, l.galat),
        l.tugas && el('div', {}, el('span', { class: 'judul-kecil' }, 'Tugas yang dibagikan'), el('ul', {}, l.tugas.map((t) =>
          el('li', {}, `${cari(t.ke).nama}: ${t.judul}${t.setelah.length ? ` (setelah ${t.setelah.join(', ')})` : ''}`)))),
        l.hasil && md(l.hasil),
        l.berkas && el('p', { class: 'ket' }, `File yang berubah menurut sistem: ${[...l.berkas.baru, ...l.berkas.ubah, ...l.berkas.hapus].join(', ') || 'tidak ada'}`),
        l.kegiatan.length > 0 && el('div', {}, el('span', { class: 'judul-kecil' }, 'Kegiatan'), el('div', { class: 'kegiatan', 'data-id': kunci }, l.kegiatan.map((k) => el('div', {}, k.t)))),
        !l.galat && !l.tugas && !l.hasil && !l.kegiatan.length && el('p', { class: 'ket' }, 'Sedang berpikir.'))));
  });

  utama.replaceChildren(
    el('div', { class: 'aksi', gaya: { 'margin-top': '0' } }, status(r.status), el('span', { class: 'ket' }, `${lama(r.dibuat, r.selesai)} · ${r.langkah.length} dari ${r.batasPanggilan} panggilan AI${r.organisasi ? ` · ${r.organisasi.nama}` : ''}${token ? ` · ${token.toLocaleString('id-ID')} token` : ''}`)),
    el('p', { class: 'brief' }, r.brief),
    (r.dokumen?.jumlah > 0 || r.dokumen?.galat) && el('p', { class: r.dokumen.galat || r.dokumen.gagal?.length ? 'ket peringatan' : 'ket' }, [
      r.dokumen.jumlah > 0 && `${r.dokumen.jumlah} dokumen di folder kerja terbaca${r.dokumen.gagal.length ? `, kecuali ${r.dokumen.gagal.join('; ')}` : ''}.`,
      r.dokumen.galat && `Dokumen tidak bisa disiapkan: ${r.dokumen.galat}.`].filter(Boolean).join(' ')) || '',
    el('div', { class: 'aksi' },
      jalan && el('button', { type: 'button', class: 'tombol', 'data-fokus': 'henti', onclick: coba(async () => { await api('POST', `jalan/${r.id}/henti`, {}); kabari('Menghentikan tim'); }) }, 'Hentikan'),
      el('button', { type: 'button', class: 'tombol', 'data-fokus': 'buka', onclick: coba(() => api('POST', `jalan/${r.id}/buka`, {})) }, 'Buka folder hasil'),
      el('span', { class: 'ket' }, r.folder)),
    ...[
      (r.laporan || r.galat || berkas?.length) && el('section', { class: 'panel' }, el('h3', {}, `Laporan ${cari(r.mulaiDari).nama}`),
        r.galat && el('p', { class: 'peringatan' }, r.galat), r.laporan && md(r.laporan),
        berkas?.map(([j, d]) => el('p', { class: 'ket' }, `${j}: ${d.slice(0, 30).join(', ')}${d.length > 30 ? ` (+${d.length - 30} lagi)` : ''}`))),
    ].filter(Boolean),
    el('h3', { class: 'bagian' }, 'Jalannya pekerjaan'),
    r.kabar && el('p', { class: 'ket' }, `${r.kabar}…`) || '',
    el('ol', { class: 'langkah' }, langkah));

  for (const [id, atas, bawah] of gulir) { const k = utama.querySelector(`.kegiatan[data-id="${id}"]`); if (k) k.scrollTop = bawah ? k.scrollHeight : atas; }
  if (fokus) utama.querySelector(`[data-fokus="${fokus}"]`)?.focus({ preventScroll: true });
}

// Markdown sederhana untuk laporan agen.
function sebaris(t) {
  return t.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((p) => (/^`.+`$/.test(p) ? el('code', {}, p.slice(1, -1)) : /^\*\*.+\*\*$/.test(p) ? el('strong', {}, p.slice(2, -2)) : p));
}
function md(teks) {
  const w = el('div', { class: 'md' });
  const b = teks.split('\n');
  const sel = (s) => s.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
  for (let i = 0; i < b.length;) {
    if (/^\s*```/.test(b[i])) {
      const kode = [];
      for (i++; i < b.length && !/^\s*```/.test(b[i]); i++) kode.push(b[i]);
      i++; w.append(el('pre', {}, el('code', {}, kode.join('\n'))));
    } else if (/^\s*\|/.test(b[i]) && /^\s*\|[\s:|-]+$/.test(b[i + 1] || '')) {
      const t = el('table', {}, el('tr', {}, sel(b[i]).map((s) => el('th', {}, sebaris(s)))));
      for (i += 2; i < b.length && /^\s*\|/.test(b[i]); i++) t.append(el('tr', {}, sel(b[i]).map((s) => el('td', {}, sebaris(s)))));
      w.append(t);
    } else if (/^#{1,6}\s/.test(b[i])) { w.append(el('h4', {}, sebaris(b[i].replace(/^#+\s*/, '')))); i++; }
    else if (/^\s*([-*]|\d+[.)])\s/.test(b[i])) {
      const urut = /^\s*\d/.test(b[i]);
      const d = el(urut ? 'ol' : 'ul', urut ? { start: parseInt(b[i], 10) } : {});
      for (; i < b.length && /^\s*([-*]|\d+[.)])\s/.test(b[i]) && /^\s*\d/.test(b[i]) === urut; i++) d.append(el('li', {}, sebaris(b[i].replace(/^\s*([-*]|\d+[.)])\s+/, ''))));
      w.append(d);
    } else if (!b[i].trim()) i++;
    else {
      const p = [b[i++]];
      while (i < b.length && b[i].trim() && !/^\s*(```|\||#{1,6}\s|[-*]\s|\d+[.)]\s)/.test(b[i])) p.push(b[i++]);
      w.append(el('p', {}, sebaris(p.join('\n'))));
    }
  }
  return w;
}

addEventListener('beforeunload', (e) => { if (kotor) e.preventDefault(); });
(coba(async () => {
  utama.replaceChildren(el('p', { class: 'ket' }, 'Memuat daftar model…'));
  [tim, mesin, organisasi, alat] = await Promise.all(['tim', 'mesin', 'organisasi', 'alat'].map((a) => api('GET', a)));
  const berjalan = (await api('GET', 'jalan')).find((r) => r.status === 'berjalan');
  if (berjalan) idJalan = berjalan.id;
  tampil();
}))();
