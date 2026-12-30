# Tim AI

Panel untuk mengatur dan menjalankan tim agen AI di komputer ini. Memakai Claude Code, Codex, dan OpenCode yang sudah login.

## Menyalakan

Klik dua kali **Tim AI** di desktop, atau cari "Tim AI" di Start Menu. Menutup jendelanya akan mematikan aplikasi. Bila tim masih bekerja, aplikasi bertanya dulu.

## Memakai

1. Pilih tim di kiri atas. Yang tersedia: **Proyek Konstruksi** dan **Tim Perangkat Lunak**.
2. **Beri tugas**: tulis brief, lampirkan berkas atau pilih folder proyek, pilih penerimanya, lalu Jalankan tim.
3. Hasil ada di folder kerja. Bila kolom folder dikosongkan, hasil masuk ke `hasil\`.

Untuk tugas kecil, beri brief langsung ke orangnya, misalnya Quantity Surveyor untuk RAB saja. Lewat Project Manager berarti lebih banyak yang ikut berpikir, jadi lebih lama dan lebih boros kuota. Sebagai gambaran, uji paket pagar (RAB, KAK, dan penilaian risiko K3) lewat Project Manager memakan 24 menit dan 14 panggilan AI, sedangkan satu orang biasanya 2-3 menit. Contoh hasilnya ada di `hasil\contoh-paket-pagar-kavling`.

## Mengatur tim

- Klik agen untuk mengubah uraian jabatan, atasan, model, dan hak aksesnya. `+ Agen` untuk menambah. "Susun dengan AI" mengisi kolom dari satu kalimat.
- **Aturan tim**: nama tim dan aturan yang dibaca semua agennya.
- **+ Tim**: membuat tim lain, kosong atau dari salinan. Setiap tim punya susunan sendiri, riwayatnya jadi satu.

## Dokumen proyek

| Jenis | Dibaca | Dibuat |
|---|---|---|
| Word | .docx, .doc | .docx |
| Excel | .xlsx, .xlsm, .xls, termasuk rumus dan sel galat | .xlsx berumus, sudah dihitung |
| PDF | teks; halaman pindaian dan gambar dilihat sebagai foto | .pdf |
| PowerPoint | .pptx | lewat skrip, belum disiapkan khusus |
| CAD | .dwg, .dxf: teks, dimensi, lapisan, luas, dan fotonya | .dxf, .dwg |

- Lampiran disalin ke subfolder `bahan`, jadi file aslinya tidak disentuh. Bila kamu memilih folder, agen bekerja langsung di folder itu.
- Selama tim bekerja ada folder `_tim-ai` di folder kerja. Itu ruang sementara dan terhapus sendiri.
- PDF hasil pindaian tidak diubah menjadi teks. Agen melihat fotonya, jadi angka kecil bisa salah baca.
- Nomor otomatis Word (1.1, a, b) tidak ikut terbaca.
- Yang dipakai: Python, Microsoft Office, dan AutoCAD di komputer ini.

## Cara kerja tim

- Atasan membagi tugas ke bawahan langsungnya, lalu memeriksa hasil. Maksimal 3 putaran pembagian tugas.
- Agen yang punya bawahan selalu hanya membaca.
- Agen yang boleh menulis bekerja bergiliran supaya tidak saling menimpa.
- Daftar file yang berubah dicatat oleh sistem, bukan dari pengakuan agen.

## Batas keamanan

| Hak akses | Claude | Codex | OpenCode |
|---|---|---|---|
| Hanya membaca | tidak punya alat tulis | sandbox baca saja | tulis dan perintah ditutup |
| Membaca + perintah | alat tulis ditutup | tetap bisa menulis di folder kerja | alat tulis ditutup |
| Menulis | folder kerja | sandbox folder kerja | folder kerja |

Commit dan push ditolak di semua mesin. Yang perlu diingat: pada Claude dan OpenCode, perintah terminal tidak dikurung sandbox, jadi secara teknis masih bisa menyentuh file di luar folder kerja. Untuk proyek penting, pakai salinannya.

Sebagian model gratis OpenCode menyimpan isi tugas untuk melatih model. Jangan pakai untuk dokumen kantor.

## Isi folder

- `data\organisasi.json`: semua tim, agen, dan aturannya. Hapus file ini untuk kembali ke tim bawaan.
- `data\tim.json`: susunan tim versi pertama, disimpan sebagai cadangan.
- `data\jalan\`: riwayat pekerjaan.
- `hasil\`: hasil kerja tim bila folder tidak dipilih.

Folder `Documents\Tim-AI` ini jangan dipindah atau diganti namanya, karena aplikasi membaca tim dan riwayat dari sini. Aplikasinya sendiri terpasang di `AppData\Local\Programs\Tim AI`.

## Mengubah aplikasi

- `bawaan.js`: isi awal kedua tim. `alat\dokumen.py`: pembaca dan pembuat dokumen.
- `npm test`: menjalankan tes.
- `npm run desktop`: mencoba perubahan tanpa mengemas.
- `npm run kemas`: mengemas ulang dan memasang versi baru. Tutup Tim AI dulu.
