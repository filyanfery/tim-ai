// Data organisasi dan agennya: pemeriksaan isian dan penyimpanan.
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ATURAN_KONSTRUKSI, TIM_KONSTRUKSI, TIM_PERANGKAT_LUNAK } from './bawaan.js';
import { HAK_AKSES } from './mesin.js';

export class SalahIsi extends Error {}

const teks = (v, maks) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, maks);

export function periksaAgen(masukan, semua, id) {
  const a = {
    id, nama: teks(masukan.nama, 120), atasan: masukan.atasan || null,
    mesin: masukan.mesin, model: teks(masukan.model, 120), effort: teks(masukan.effort, 20), akses: masukan.akses,
    tugas: teks(masukan.tugas, 6000), boleh: teks(masukan.boleh, 6000), tidakBoleh: teks(masukan.tidakBoleh, 6000), acuan: teks(masukan.acuan, 3000),
  };
  if (!a.nama) throw new SalahIsi('Nama / jabatan belum diisi');
  if (!a.tugas) throw new SalahIsi('Tugas pokok belum diisi');
  if (!['claude', 'codex', 'opencode'].includes(a.mesin)) throw new SalahIsi('Mesin tidak dikenal');
  if (!/^[\w./:-]+$/.test(a.model) || a.model.startsWith('-')) throw new SalahIsi('Nama model tidak sah');
  if (!/^[a-z]*$/.test(a.effort)) throw new SalahIsi('Effort tidak sah');
  if (!HAK_AKSES.includes(a.akses)) throw new SalahIsi('Hak akses tidak sah');
  if (a.atasan && !semua.some((x) => x.id === a.atasan)) throw new SalahIsi('Atasan tidak ditemukan');
  for (let p = a.atasan; p; p = semua.find((x) => x.id === p)?.atasan) {
    if (p === id) throw new SalahIsi('Atasan tidak boleh dirinya sendiri atau bawahannya');
  }
  return a;
}

export function tulisJson(berkas, isi) {
  mkdirSync(path.dirname(berkas), { recursive: true });
  const sementara = `${berkas}.${process.pid}.tmp`;
  writeFileSync(sementara, JSON.stringify(isi, null, 2));
  renameSync(sementara, berkas);
}

const idBaru = () => randomUUID().slice(0, 8);
const pimpinan = () => ({ id: idBaru(), nama: 'Pimpinan', atasan: null, mesin: 'claude', model: 'claude-opus-5-6', effort: 'high', akses: 'baca', tugas: 'Menerima brief, membagi tugas ke bawahan, dan memeriksa hasilnya.', boleh: '', tidakBoleh: '', acuan: '' });

/** Semua organisasi dalam satu berkas: { aktif, daftar: [{ id, nama, aturan, agen }] }. Perubahan agen selalu mengenai organisasi yang aktif. */
export class GudangTim {
  /** @param lama berkas tim versi pertama (satu daftar agen). Dibaca sekali saat pindah, tidak diubah. */
  constructor(berkas, lama) {
    this.berkas = berkas;
    if (!existsSync(berkas)) {
      const agen = lama && existsSync(lama) ? JSON.parse(readFileSync(lama, 'utf8')) : TIM_PERANGKAT_LUNAK;
      tulisJson(berkas, { aktif: 'konstruksi', daftar: [
        { id: 'konstruksi', nama: 'Proyek Konstruksi', aturan: ATURAN_KONSTRUKSI, agen: TIM_KONSTRUKSI },
        { id: 'perangkat-lunak', nama: 'Tim Perangkat Lunak', aturan: '', agen },
      ] });
    }
    this.data = JSON.parse(readFileSync(berkas, 'utf8'));
  }
  #simpan(baru) { tulisJson(this.berkas, baru); this.data = baru; }
  #cari(id) {
    const o = this.data.daftar.find((x) => x.id === id);
    if (!o) throw new SalahIsi('Tim tidak ditemukan');
    return o;
  }
  get aktif() { return this.#cari(this.data.aktif); }
  get agen() { return this.aktif.agen; }
  #simpanAgen(agen) { this.#simpan({ ...this.data, daftar: this.data.daftar.map((o) => (o.id === this.data.aktif ? { ...o, agen } : o)) }); }

  // --- organisasi ---
  ringkas() { return { aktif: this.data.aktif, daftar: this.data.daftar.map(({ id, nama, aturan, agen }) => ({ id, nama, aturan, jumlah: agen.length })) }; }
  #namaSah(m, id) {
    const nama = teks(m.nama, 80);
    if (!nama) throw new SalahIsi('Nama tim belum diisi');
    if (this.data.daftar.some((o) => o.id !== id && o.nama.toLowerCase() === nama.toLowerCase())) throw new SalahIsi('Sudah ada tim dengan nama itu');
    return nama;
  }
  buatOrganisasi(m) {
    const asal = m.salin ? structuredClone(this.#cari(m.salin)) : { aturan: '', agen: [pimpinan()] };
    const o = { id: idBaru(), nama: this.#namaSah(m), aturan: asal.aturan, agen: asal.agen };
    this.#simpan({ aktif: o.id, daftar: [...this.data.daftar, o] });
  }
  ubahOrganisasi(id, m) {
    this.#cari(id);
    const isi = { nama: this.#namaSah(m, id), aturan: teks(m.aturan, 6000) };
    this.#simpan({ ...this.data, daftar: this.data.daftar.map((o) => (o.id === id ? { ...o, ...isi } : o)) });
  }
  pilihOrganisasi(id) { this.#cari(id); this.#simpan({ ...this.data, aktif: id }); }
  hapusOrganisasi(id) {
    this.#cari(id);
    const daftar = this.data.daftar.filter((o) => o.id !== id);
    if (!daftar.length) throw new SalahIsi('Harus ada minimal satu tim');
    this.#simpan({ aktif: this.data.aktif === id ? daftar[0].id : this.data.aktif, daftar });
  }

  // --- agen di organisasi aktif ---
  tambah(m) {
    const a = periksaAgen(m, this.agen, idBaru());
    this.#simpanAgen([...this.agen, a]);
    return a;
  }
  ubah(id, m) {
    if (!this.agen.some((x) => x.id === id)) throw new SalahIsi('Agen tidak ditemukan');
    const a = periksaAgen(m, this.agen, id);
    this.#simpanAgen(this.agen.map((x) => (x.id === id ? a : x)));
    return a;
  }
  // Bawahan agen yang dihapus naik ke atasannya, supaya tidak ada yang terlepas dari tim.
  hapus(id) {
    const a = this.agen.find((x) => x.id === id);
    if (!a) throw new SalahIsi('Agen tidak ditemukan');
    if (this.agen.length === 1) throw new SalahIsi('Tim harus punya minimal satu agen');
    this.#simpanAgen(this.agen.filter((x) => x.id !== id).map((x) => (x.atasan === id ? { ...x, atasan: a.atasan } : x)));
  }
}
