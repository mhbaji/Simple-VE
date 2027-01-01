# Simple VE

Aplikasi desktop video editing untuk pemakaian sendiri di Windows (GPU NVIDIA).

## Acuan
- Fitur: `docs/PRD_Aplikasi_Video_Editing_Sederhana.md`
- Teknologi dan tahapan: `docs/Rencana_Teknis_Video_Editor.md`
- Tampilan: gambar di `docs/desain/` (`Main-merekam.png` = saat merekam suara). Sumber HTML di `docs/desain/sumber/` untuk warna, ukuran, dan teks; hanya referensi, jangan dijalankan atau disalin mentah.
- Nama file, angka, dan isi di gambar hanya contoh.

## Aturan kerja
- Gunakan bahasa Indonesia, termasuk teks antarmuka.
- Kerjakan satu tahap saja, sesuai urutan. Tunggu persetujuan sebelum lanjut.
- Tahap selesai jika kriteria "Selesai jika" sudah diuji. Sebutkan jika ada yang belum diuji.
- Di akhir tahap, berikan SATU baris perintah untuk dijalankan pemilik di Command Prompt:
  `git add <file yang berubah> && git commit -m "<pesan satu baris>"`
- Jangan menjalankan `git commit` atau `git push` sendiri.
- Rekaman suara, model AI, media, dan file besar harus tercakup `.gitignore`.
- Sebelum menulis ulang speech to text atau OmniVoice, periksa dulu modul yang sudah ada. Minta lokasi foldernya.

## Tahap 0
- Folder ini sudah berisi `CLAUDE.md`, `docs/`, dan `.gitignore`. Jangan hapus atau timpa.
- Buat kerangka Tauri di folder sementara, lalu pindahkan ke sini. Gabungkan `.gitignore`.
- Cek dulu alat yang sudah terpasang sebelum memasang yang baru.
