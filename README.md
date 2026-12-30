# Tim AI

Aplikasi desktop Windows untuk menyusun dan menjalankan tim agen AI. Setiap agen punya jabatan, atasan, model, dan hak akses sendiri. Atasan membagi tugas ke bawahannya, lalu memeriksa hasilnya.

Tim bawaan: **Proyek Konstruksi** (9 agen) dan **Tim Perangkat Lunak** (7 agen).

Cara memakai, jenis dokumen yang didukung, dan batas keamanannya ada di [BACA-DULU.md](BACA-DULU.md).

## Yang dibutuhkan

- Windows dan Node.js 22 atau lebih baru
- Claude Code, Codex, atau OpenCode yang sudah login, sesuai mesin yang dipakai agennya
- Untuk dokumen proyek: Python dengan `python-docx`, `openpyxl`, `PyMuPDF`, `ezdxf`, `reportlab`, `python-pptx`, dan `Pillow`; Microsoft Office; AutoCAD untuk file DWG

## Memasang

Taruh folder ini di `Documents\Tim-AI`, lalu jalankan:

```
npm install
npm run kemas
```

Perintah kedua mengemas aplikasi dan membuat pintasan di desktop. Untuk mencoba tanpa mengemas: `npm run desktop`. Untuk menjalankan tes: `npm test`.

## Yang tidak ikut disimpan di sini

Folder `data` (susunan tim yang sudah diubah dan riwayat) dan `hasil` (dokumen hasil kerja) hanya ada di komputer masing-masing. Bila `data` kosong, aplikasi mulai dari tim bawaan.
