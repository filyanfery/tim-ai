# Tim AI

Aplikasi desktop Windows untuk menyusun dan menjalankan tim agen AI. Setiap agen punya jabatan, atasan, model, dan hak akses sendiri. Atasan membagi tugas ke bawahannya, lalu memeriksa hasilnya.

Tim bawaan: **Proyek Konstruksi** (9 agen) dan **Tim Perangkat Lunak** (7 agen).

Cara memakai, jenis dokumen yang didukung, dan batas keamanannya ada di [BACA-DULU.md](BACA-DULU.md).

## Mengunduh

**[Unduh Tim AI untuk Windows](https://github.com/filyanfery/tim-ai/releases/latest/download/Tim-AI-windows-x64.zip)** (ZIP, sekitar 150 MB, Windows 64-bit)

1. Klik kanan file ZIP, pilih **Extract All**.
2. Buka folder **Tim AI**, lalu klik dua kali **Tim AI.exe**.
3. Bila Windows menampilkan "Windows protected your PC", itu karena aplikasi ini belum bertanda tangan digital. Klik **More info**, lalu **Run anyway** bila kamu memercayai sumbernya.

Aplikasi menyimpan susunan tim dan hasil kerja di `Documents\Tim-AI`.

## Yang dibutuhkan

- Mesin AI yang sudah terpasang dan login dengan akunmu sendiri: Claude Code, Codex, atau OpenCode. Tim Proyek Konstruksi memakai Claude Code dan Codex; mesin tiap agen bisa diganti di **Atur tim**. Pemakaiannya memotong kuota akunmu.
- Untuk membaca dan membuat dokumen: Python, lalu `pip install python-docx openpyxl PyMuPDF ezdxf reportlab python-pptx Pillow`
- Microsoft Office untuk menghitung ulang Excel dan membuka format lama; AutoCAD untuk file DWG

Hasil tim adalah draf. Perhitungan struktur, gambar, dan dokumen K3 harus diperiksa tenaga ahli yang berwenang.

## Memasang dari kode

Perlu Node.js 22 atau lebih baru. Taruh folder ini di `Documents\Tim-AI`, lalu jalankan:

```
npm install
npm run kemas
```

Perintah kedua mengemas aplikasi dan membuat pintasan di desktop. Untuk mencoba tanpa mengemas: `npm run desktop`. Untuk menjalankan tes: `npm test`.

## Yang tidak ikut disimpan di sini

Folder `data` (susunan tim yang sudah diubah dan riwayat) dan `hasil` (dokumen hasil kerja) hanya ada di komputer masing-masing. Bila `data` kosong, aplikasi mulai dari tim bawaan.
