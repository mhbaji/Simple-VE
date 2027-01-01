# PRD: Simple VE (Aplikasi Video Editing Sederhana)

**Versi:** 1.1 (draf konsep) · **Tanggal:** 1 Januari 2027

## 1. Latar Belakang dan Tujuan

Membuat aplikasi editing video desktop sederhana untuk pemakaian sendiri di PC Windows. Fokusnya pekerjaan dasar: potong, sambung, caption, voice over dengan suara sendiri, dan aset animasi yang bisa dipakai ulang.

**Ukuran berhasil (MVP):** satu video bisa diimpor, dipotong, disambung, diberi caption dan aset, lalu diekspor ke MP4 tanpa memakai aplikasi lain.

## 2. Pengguna

Pembuat konten perorangan (pemilik aplikasi). Tidak perlu login atau multi-user.

## 3. Ruang Lingkup

**Termasuk di MVP:** potong, sambung, caption dari SRT, auto caption, text to speech dengan clone suara sendiri, generator aset Remotion, generator efek suara dan audio, library aset, autosave, crop dan posisi, timeline berlapis, musik latar, gambar dan B-roll, transisi sederhana, atur kecepatan, shortcut keyboard, caption sorot per kata, pembersih audio, thumbnail, edit klip (salin, snapping, freeze frame, flip), pisah/bisukan audio, rekam mikrofon, hubungkan ulang file, pilihan kualitas ekspor, menu Advance, teks bebas, volume per klip, grid dan area aman, halaman pengaturan, koneksi ke asisten AI lewat MCP, ekspor MP4.

**Belum termasuk:** generate video AI, transisi kompleks, color grading lanjutan, mixing audio lanjutan, logo/watermark, hapus jeda diam otomatis, edit lewat teks transkrip (ditunda), kolaborasi, cloud, versi mobile.

## 4. Fitur dan Kriteria Selesai

### F1. Project
- Buat, simpan, dan buka project.
- Video asli tidak pernah diubah. Project hanya menyimpan daftar potongan.
- **Selesai jika:** project yang ditutup bisa dibuka lagi dengan timeline yang sama.

### F2. Impor dan preview
- Impor MP4, MOV, dan WebM.
- Preview dengan play, pause, dan geser posisi.

### F3. Potong
- Split di posisi playhead, atur titik awal dan akhir, hapus bagian.
- Undo dan redo.
- **Selesai jika:** hasil ekspor sesuai titik potong, selisih maksimal 1 frame.

### F4. Sambung
- Beberapa klip disusun di timeline dan urutannya bisa digeser.
- Resolusi atau FPS yang berbeda disamakan otomatis mengikuti setelan project.
- **Selesai jika:** audio tetap sinkron setelah disambung.

### F5. Caption dari SRT
- Impor file SRT, tampil di preview.
- Edit teks dan waktu per baris.
- Atur font, ukuran, warna, latar, dan posisi.
- Pilihan ekspor: caption menempel di video (burn-in) atau file SRT terpisah.
- Caption mengikuti perubahan potongan (waktunya dihitung ulang).

### F6. Auto caption (speech to text)
- Memakai ulang modul speech to text yang sudah pernah dibuat.
- Hasilnya masuk ke editor caption yang sama dengan F5, dan bisa diekspor sebagai SRT.
- Bahasa utama: Indonesia.
- **Selesai jika:** dari satu klik, caption muncul di timeline dan bisa dikoreksi.

### F7. Generator aset (Remotion)
- Pilih template: judul, lower third, call to action, latar animasi.
- Isi parameter (teks, warna, durasi), preview, lalu render.
- Aset overlay dirender dengan latar transparan.
- **Selesai jika:** aset hasil render bisa langsung ditaruh di timeline.

### F8. Library aset
- Aset tersimpan di folder global, bukan di dalam satu project.
- Bisa dicari, di-preview, diganti nama, dihapus, dan dipakai di project lain.
- Parameter template ikut disimpan supaya aset bisa diedit dan dirender ulang.

### F9. Text to speech (suara sendiri)
- Memakai OmniVoice. Modul yang sudah ada dipakai ulang jika tersedia.
- Profil suara pemilik disimpan sekali, lalu dipakai di semua project.
- Ketik atau tempel naskah per bagian, generate, dengarkan, ulangi bagian yang kurang pas.
- Hasil audio disimpan di library dan bisa ditaruh di timeline sebagai voice over.
- Volume audio asli video bisa dikecilkan atau dimatikan.
- Caption bisa dibuat langsung dari naskah voice over.
- Hanya untuk suara sendiri.
- **Selesai jika:** naskah berbahasa Indonesia menjadi voice over di timeline tanpa rekaman ulang.

### F10. Generator aset audio
- Ketik deskripsi suara (misalnya "whoosh pendek" atau "notifikasi unik"), pilih durasi, generate beberapa variasi.
- Dengarkan, potong bagian hening, atur volume dan fade, lalu simpan yang cocok.
- Masuk ke library global (F8) dengan nama, tag, dan deskripsi asal, sehingga bisa dipakai di semua project.
- Bisa juga impor file audio sendiri (WAV, MP3) ke library.
- Ditaruh di timeline pada track audio terpisah.
- Alat usulan: Stable Audio 3 Small SFX, berjalan lokal.
- **Selesai jika:** efek suara yang dibuat di satu project bisa dipakai di project lain.

### F11. Autosave dan pemulihan
- Project tersimpan otomatis setelah setiap perubahan.
- Setelah aplikasi tertutup mendadak, ada pilihan memulihkan kerjaan terakhir.

### F12. Crop dan posisi video
- Crop, zoom, geser, putar.
- Video 16:9 bisa disesuaikan ke 9:16, dengan pilihan latar blur atau warna polos.

### F13. Timeline berlapis
- Track untuk video utama, overlay (aset, gambar, B-roll), caption, voice over, musik, dan efek suara.
- Tiap track bisa disembunyikan, dibisukan, atau dikunci.

### F14. Musik latar
- Impor dari file atau library, atur volume, fade in dan fade out.
- Volume otomatis mengecil saat ada suara bicara.

### F15. Gambar dan B-roll
- Taruh gambar atau video di atas video utama, atur ukuran, posisi, dan durasi.

### F16. Fade dan transisi sederhana
- Fade in, fade out, dan cross dissolve.

### F17. Atur kecepatan
- Percepat atau perlambat klip (0,25x sampai 4x), nada suara tetap wajar.

### F18. Shortcut keyboard
- Split, hapus, play/pause, undo, redo, simpan, dan zoom timeline.

### F19. Caption sorot per kata
- Kata yang sedang diucapkan diberi warna berbeda.
- Waktu per kata diambil dari speech to text. SRT biasa tidak menyimpannya, jadi audio perlu diproses dulu.

### F20. Pembersih audio
- Kurangi noise latar dan ratakan volume dengan satu klik.
- Bisa dibandingkan sebelum dan sesudah.

### F21. Thumbnail dari frame video
- Pilih frame, tambahkan teks atau aset, ekspor PNG atau JPG.

### F22. Edit klip di timeline
- Salin, tempel, duplikat, dan pilih banyak klip.
- Snapping antar klip dan ke playhead.
- Freeze frame dan flip.

### F23. Audio klip dan rekaman
- Pisahkan audio dari video, atau bisukan.
- Rekam suara langsung dari mikrofon ke timeline.
- Saat merekam, klip muncul di timeline mulai dari posisi playhead dan memanjang secara langsung, dengan penghitung durasi.
- Video ikut diputar (tanpa suara) selama merekam, supaya ucapan bisa disesuaikan dengan gambar.
- Setelah berhenti, rekaman bisa langsung didengarkan, diulang, atau dihapus.

### F24. Hubungkan ulang file
- Jika file video dipindah atau diganti nama, aplikasi menandainya dan pemilik bisa memilih lokasi barunya.

### F25. Kualitas ekspor
- Pilih tingkat kualitas, tampilkan perkiraan ukuran file sebelum ekspor.

### F26. Menu Advance
- Menu terpisah supaya tampilan utama tetap sederhana.
- Atur kecerahan, kontras, dan saturasi.
- Blur area (wajah, nomor telepon): kotak blur ditaruh manual, posisi dan durasinya bisa diatur. Tanpa pelacakan otomatis supaya tetap ringan.

### F27. Teks bebas
- Ketik teks langsung di preview; atur font, ukuran, warna, posisi, dan durasi.

### F28. Volume per klip
- Keraskan, kecilkan, atau bisukan tiap klip di timeline.

### F29. Grid dan area aman
- Grid kotak-kotak di preview, bisa dinyalakan dan dimatikan, jumlah kotaknya bisa dipilih.
- Garis tengah dan snapping objek ke grid.
- Garis panduan area aman 9:16 supaya teks tidak tertutup tombol TikTok atau Reels.
- Grid dan garis panduan tidak ikut terekspor.

### F30. Pengaturan
- Pilih folder library, project, dan model AI (bisa di drive lain).

### F31. Koneksi ke asisten AI (MCP)
- Aplikasi menyediakan server MCP lokal, sehingga bisa dikendalikan dari Claude (Desktop atau Code), ChatGPT desktop atau Codex, Google Antigravity, dan OpenCode.
- Perintah yang dibuka: baca project dan transkrip, potong dan susun klip, buat dan edit caption, teks bebas, voice over, efek suara, aset Remotion, dan ekspor.
- Contoh perintah: "buatkan caption, lalu perbaiki ejaannya".
- Perubahan dari AI langsung terlihat di aplikasi dan bisa di-undo.
- Hapus aset atau project, dan menimpa file, harus dikonfirmasi di aplikasi.
- Bisa dimatikan di halaman pengaturan. Hanya menerima koneksi dari PC sendiri.
- Tidak perlu API key di aplikasi; pemakaian AI mengikuti akun masing-masing.
- **Selesai jika:** satu alur potong dan caption bisa dijalankan dari asisten AI.

### F32. Ekspor
- MP4 (H.264 + AAC), pilihan 16:9 atau 9:16, 720p atau 1080p.
- Durasi video sampai 30 menit.
- Render memakai GPU NVIDIA (NVENC) sebagai bawaan, dengan cadangan CPU jika gagal.
- Model AI (speech to text, text to speech, efek suara) memakai GPU (CUDA) jika modulnya mendukung.
- Render aset Remotion memakai NVENC untuk H.264/H.265 (Remotion 4.0.484 ke atas, driver NVIDIA 525+ disarankan). Aset berlatar transparan kemungkinan tetap diproses CPU.
- Tahap filter seperti caption dan overlay bisa tetap memakai CPU, jadi kecepatan diukur di PC.
- Layar render menampilkan progres, tahap, waktu berjalan, sisa waktu, encoder, batal, dan jalankan di latar.
- Tampilkan progres dan tombol batal.

## 5. Alur Pemakaian

1. Buat project, pilih rasio.
2. Impor video.
3. Potong dan susun klip.
4. Impor SRT atau jalankan auto caption, lalu koreksi.
5. Buat voice over dari naskah (jika perlu).
6. Tambahkan aset dari library, atau buat aset baru.
7. Ekspor.

## 6. Usulan Teknis

Aplikasi desktop Windows (ada installer .exe), dibuka tanpa browser. Usulan ini disesuaikan lagi setelah folder speech to text dan OmniVoice diperiksa.

| Bagian | Usulan |
|---|---|
| Kerangka desktop | Tauri (Rust), tampilan lewat WebView2 bawaan Windows |
| Tampilan | React + TypeScript (Vite) |
| Proses lokal | Rust |
| Render aset | Node.js, dijalankan hanya saat dibutuhkan (syarat Remotion) |
| Potong, sambung, ekspor | FFmpeg |
| Aset animasi | Remotion |
| Speech to text | Modul yang sudah ada |
| Text to speech | OmniVoice |
| Efek suara | Stable Audio 3 Small SFX (cadangan: MOSS-SoundEffect) |
| Koneksi asisten AI | Server MCP di Rust (SDK resmi `rmcp`) |
| Data project | File JSON |

Struktur folder ada di dokumen Rencana Teknis.

**Catatan lisensi Remotion:** gratis untuk perorangan dan tim sampai 3 orang, termasuk untuk komersial. Organisasi yang lebih besar perlu lisensi berbayar. Cek lagi sebelum aplikasi dibagikan: https://www.remotion.dev/docs/license/faq

**Catatan lisensi efek suara** (dari ringkasan pihak ketiga, baca lisensi resminya sebelum dipakai):
- Stable Audio 3 Small SFX: Stability AI Community License, komersial gratis untuk pendapatan tahunan di bawah US$1 juta. Bisa jalan di CPU, di GPU sekitar 2 GB VRAM, durasi sampai 120 detik.
- MOSS-SoundEffect v2.0: Apache 2.0, durasi sampai 30 detik, perkiraan VRAM 6-8 GB.
- Sumber: https://freakyjolly.com/best-local-text-to-sfx-ai-models/

## 7. Kebutuhan Non-Fungsional

- Aplikasi harus ringan: speech to text, text to speech, efek suara, dan Remotion hanya dijalankan saat dipakai, lalu ditutup untuk melepas memori.
- Perangkat: PC MSI (disebut "Den A15"), Windows, ada GPU. Tipe GPU dan VRAM perlu dicek.
- Berjalan offline, dengan catatan modul speech to text dan OmniVoice juga mendukungnya. Model efek suara diunduh sekali di awal.
- Video tidak diunggah ke server luar. Jika dihubungkan ke asisten AI, teks seperti transkrip dan nama file yang dibaca AI terkirim ke penyedianya.
- Preview tetap lancar untuk video 1080p berdurasi sampai 30 menit (target awal).
- Antarmuka berbahasa Indonesia.

**Draf tampilan:** https://claude.ai/artifact/DFwcWVoejiSicyNj88PNF3

## 8. Tahapan Pengerjaan

Rincian tahapan, kriteria selesai, dan pesan commit ada di **Rencana_Teknis_Video_Editor.md**.

## 9. Risiko

| Risiko | Penanganan |
|---|---|
| WebView2 tidak bisa memutar sebagian codec (misalnya MOV tertentu) | Buat file proxy MP4 dengan FFmpeg khusus untuk preview |
| Preview dan hasil ekspor berbeda (terutama caption) | Pakai font dan aturan posisi yang sama, uji sejak tahap 3 |
| Potongan tidak tepat karena keyframe | Encode ulang saat ekspor |
| Render aset transparan lambat atau berat | Render sekali, simpan di library |
| Akurasi caption bahasa Indonesia kurang | Sediakan koreksi manual |
| Memori GPU tidak cukup | Jalankan speech to text, TTS, dan render bergantian |
| Pengucapan TTS bahasa Indonesia kurang pas | Generate per bagian, sediakan kamus ejaan untuk istilah asing |

## 10. Dicek di PC

- Folder speech to text: lokasinya dan engine yang dipakai.
- OmniVoice: apakah ada di folder yang sama, dan apakah profil suara sudah ada.
- Tipe GPU dan VRAM (Task Manager > Performance > GPU).
